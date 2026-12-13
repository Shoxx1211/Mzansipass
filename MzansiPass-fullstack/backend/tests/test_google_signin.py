"""Google sign-in unit/integration tests: mocked Google network, temporary SQLite."""
import os
import unittest
from unittest.mock import patch

from flask import Flask
from flask_jwt_extended import JWTManager, create_access_token

from google_signin import google_signin_bp, verify_google_credential, _visits
from models import db, bcrypt, GoogleIdentity, User, UserRole


CLAIMS = {
    "google_subject": "123456789098765432100",
    "email": "testpassenger@gmail.com",
    "name": "Test Commuter",
}
TOKEN = "test-only-google-credential-value-not-a-real-token"


class GoogleSignInTests(unittest.TestCase):
    def setUp(self):
        _visits.clear()
        self.env = patch.dict(os.environ, {
            "GOOGLE_CLIENT_ID": "123456.apps.googleusercontent.com"
        })
        self.env.start()
        self.app = Flask(__name__)
        self.app.config.update(
            TESTING=True,
            SECRET_KEY="test-only-secret-not-for-production-12345",
            JWT_SECRET_KEY="different-test-only-jwt-secret-123456789",
            SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
            JWT_COOKIE_SECURE=False,
        )
        db.init_app(self.app)
        bcrypt.init_app(self.app)
        JWTManager(self.app)
        self.app.register_blueprint(google_signin_bp, url_prefix="/auth")
        self.ctx = self.app.app_context()
        self.ctx.push()
        db.create_all()
        self.client = self.app.test_client()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.ctx.pop()
        self.env.stop()

    def test_runtime_public_client_id_contains_no_secret(self):
        result = self.client.get("/auth/google/config")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.get_json(), {
            "clientId": "123456.apps.googleusercontent.com", "enabled": True
        })
        self.assertEqual(result.headers["Cache-Control"], "no-store")
        self.assertNotIn("secret", result.get_data(as_text=True).lower())
        with patch.dict(os.environ, {"GOOGLE_CLIENT_ID": ""}):
            missing = self.client.get("/auth/google/config")
        self.assertEqual(missing.get_json(), {"clientId": "", "enabled": False})

    def test_disabled_without_google_client_id(self):
        with patch.dict(os.environ, {"GOOGLE_CLIENT_ID": ""}):
            res = self.client.post("/auth/google", json={"credential": TOKEN})
        self.assertEqual(res.status_code, 503)

    def test_requires_valid_verified_token(self):
        with patch("google_signin.verify_google_credential", return_value=None):
            res = self.client.post("/auth/google", json={"credential": TOKEN})
        self.assertEqual(res.status_code, 401)
        self.assertEqual(User.query.count(), 0)

    def test_creates_passwordless_google_account_and_reuses_subject(self):
        with patch("google_signin.verify_google_credential", return_value=CLAIMS):
            first = self.client.post("/auth/google", json={"credential": TOKEN})
            second = self.client.post("/auth/google", json={"credential": TOKEN})
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(User.query.count(), 1)
        self.assertEqual(GoogleIdentity.query.count(), 1)
        self.assertEqual(first.get_json()["user"]["email"], CLAIMS["email"])
        self.assertTrue(first.get_json()["access_token"])
        user = User.query.first()
        self.assertTrue(user.password_hash)
        self.assertFalse(user.check_password(TOKEN))

    def test_cannot_take_over_existing_password_account_by_email(self):
        user = User(email=CLAIMS["email"], name="Original", role=UserRole.user)
        user.set_password("test-only-password-long-enough")
        db.session.add(user)
        db.session.commit()
        with patch("google_signin.verify_google_credential", return_value=CLAIMS):
            result = self.client.post("/auth/google", json={"credential": TOKEN})
        self.assertEqual(result.status_code, 409)
        self.assertEqual(GoogleIdentity.query.count(), 0)
        self.assertEqual(User.query.count(), 1)

    def test_existing_password_user_can_link_google_only_after_login(self):
        user = User(email=CLAIMS["email"], name="Original", role=UserRole.user)
        user.set_password("test-only-password-long-enough")
        db.session.add(user)
        db.session.commit()
        auth = create_access_token(identity=str(user.id), additional_claims={"role": "passenger"})
        with patch("google_signin.verify_google_credential", return_value=CLAIMS):
            result = self.client.post("/auth/google/link",
                headers={"Authorization": f"Bearer {auth}"},
                json={"credential": TOKEN})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(GoogleIdentity.query.count(), 1)
        self.assertEqual(GoogleIdentity.query.first().user_id, user.id)

    def test_google_account_delete_requires_matching_subject(self):
        user = User(email=CLAIMS["email"], name="Test", role=UserRole.user)
        user.set_password("an-unavailable-random-password")
        db.session.add(user)
        db.session.flush()
        db.session.add(GoogleIdentity(google_subject=CLAIMS["google_subject"],user_id=user.id))
        db.session.commit()
        auth = create_access_token(identity=str(user.id),additional_claims={"role":"passenger"})
        with patch("google_signin.verify_google_credential",return_value={
            **CLAIMS,"google_subject":"DIFFERENT-GOOGLE-ACCOUNT"
        }):
            denied = self.client.post("/auth/google/delete",
                headers={"Authorization":f"Bearer {auth}"},
                json={"credential":TOKEN})
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(User.query.count(), 1)

        with patch("google_signin.verify_google_credential",return_value=CLAIMS):
            deleted = self.client.post("/auth/google/delete",
                headers={"Authorization":f"Bearer {auth}"},
                json={"credential":TOKEN})
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(User.query.count(), 0)

    def test_verifier_rejects_unverified_email_and_bad_issuer(self):
        verified = {
            "sub": CLAIMS["google_subject"], "email": CLAIMS["email"],
            "email_verified": True, "name": CLAIMS["name"],
            "iss": "https://accounts.google.com",
        }
        with patch("google_signin.id_token.verify_oauth2_token",return_value=verified) as verify:
            found = verify_google_credential(TOKEN,"123456.apps.googleusercontent.com")
        self.assertEqual(found, CLAIMS)
        self.assertEqual(verify.call_args.args[2],"123456.apps.googleusercontent.com")
        with patch("google_signin.id_token.verify_oauth2_token",return_value={
            **verified,"email_verified":False
        }):
            self.assertIsNone(verify_google_credential(TOKEN,"123456.apps.googleusercontent.com"))
        with patch("google_signin.id_token.verify_oauth2_token",return_value={
            **verified,"iss":"evil.example"
        }):
            self.assertIsNone(verify_google_credential(TOKEN,"123456.apps.googleusercontent.com"))


if __name__ == "__main__":
    unittest.main()
