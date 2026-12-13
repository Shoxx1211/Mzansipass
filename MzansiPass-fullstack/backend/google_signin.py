"""Google Identity Services for Pulse's browser/PWA pilot.

The Google ID token is verified against Google's signing keys, issuer and the
exact configured OAuth client ID. Never trust an email sent by the browser.

Google-first registration is enabled only after the owner configures the Google
Cloud OAuth consent screen and GOOGLE_CLIENT_ID. No default/fallback client ID.
The native Android app needs its own Credential Manager flow in a later release.
"""
from collections import defaultdict, deque
from datetime import datetime
from hashlib import sha256
import os
import re
import secrets
import threading
import time

from flask import Blueprint, jsonify, request
from flask_jwt_extended import create_access_token, create_refresh_token, get_jwt, get_jwt_identity, jwt_required, set_refresh_cookies, unset_jwt_cookies
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from google.auth.exceptions import GoogleAuthError

from models import db, User, UserRole, GoogleIdentity

google_signin_bp = Blueprint("google_signin", __name__)

@google_signin_bp.get("/google/config")
def public_google_config():
    """Public OAuth client ID for browser sign-in; never a client secret.

    Render's runtime environment is the source of truth. Vite build-time
    values can be absent or stale after environment variable changes.
    """
    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    if not client_id.endswith(".apps.googleusercontent.com"):
        client_id = ""
    response = jsonify({"clientId": client_id, "enabled": bool(client_id)})
    response.headers["Cache-Control"] = "no-store"
    return response

_lock = threading.Lock()
_visits = defaultdict(deque)


def _allow_attempt():
    """Small in-memory pilot guard; public launch needs shared gateway limits."""
    addr = request.remote_addr or "unknown"
    fingerprint = sha256(addr.encode("utf-8")).hexdigest()
    now = time.monotonic()
    with _lock:
        hits = _visits[fingerprint]
        while hits and hits[0] <= now - 60:
            hits.popleft()
        if len(hits) >= 12:
            return False
        hits.append(now)
        return True


def verify_google_credential(credential, client_id):
    """Return sanitized identity claims or None; no unverified email linking."""
    if not isinstance(credential, str) or not 20 <= len(credential) <= 6000:
        return None
    if not isinstance(client_id, str) or not client_id.strip():
        return None
    try:
        claims = id_token.verify_oauth2_token(
            credential, GoogleRequest(), client_id,
        )
    except (ValueError, GoogleAuthError, OSError):
        return None
    if not isinstance(claims, dict):
        return None
    if claims.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        return None
    if claims.get("email_verified") is not True:
        return None
    email = str(claims.get("email") or "").strip().lower()
    subject = claims.get("sub")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(email) > 180:
        return None
    if not isinstance(subject, str) or not 5 <= len(subject) <= 255:
        return None
    display_name = str(claims.get("name") or "").strip()
    return {
        "google_subject": subject,
        "email": email,
        "name": (display_name or email.split("@")[0])[:120],
    }


def _issue_session(user):
    response = jsonify({
        "user": {
            "id": str(user.id),
            "email": user.email,
            "name": user.name or user.email.split("@")[0],
            "role": "passenger",
        },
        "access_token": create_access_token(
            identity=str(user.id), additional_claims={"role": "passenger"},
        ),
    })
    set_refresh_cookies(
        response,
        create_refresh_token(
            identity=str(user.id), additional_claims={"role": "passenger"},
        ),
    )
    response.headers["Cache-Control"] = "no-store"
    return response


def _verified_request():
    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    if not client_id:
        return None, (jsonify({"message": "Google sign-in is not enabled for this beta yet."}), 503)
    if not _allow_attempt():
        return None, (jsonify({"message": "Too many Google sign-in attempts. Try again later."}), 429)
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return None, (jsonify({"message": "Invalid Google sign-in request."}), 400)
    identity = verify_google_credential(data.get("credential"), client_id)
    if not identity:
        return None, (jsonify({"message": "Could not verify your Google account. Please try again."}), 401)
    return identity, None


@google_signin_bp.post("/google")
def google_login():
    identity, error = _verified_request()
    if error is not None:
        return error

    link = GoogleIdentity.query.filter_by(
        google_subject=identity["google_subject"],
    ).first()
    if link:
        user = db.session.get(User, link.user_id)
        if not user or user.email != identity["email"]:
            return jsonify({"message": "Google account details have changed. Contact Pulse support."}), 409
        return _issue_session(user)

    # Never automatically take over a password account just because an ID
    # token has an email matching an existing Pulse account.
    if User.query.filter_by(email=identity["email"]).first():
        return jsonify({"message": "This email already has a Pulse account. Sign in with your password first; then link Google from your account settings."}), 409

    user = User(email=identity["email"], name=identity["name"], role=UserRole.user)
    # Existing User.password_hash is non-null. This high-entropy random value
    # is not issued to the user and cannot be guessed/used as a login password.
    user.set_password(secrets.token_urlsafe(48))
    db.session.add(user)
    db.session.flush()
    db.session.add(GoogleIdentity(google_subject=identity["google_subject"], user_id=user.id))
    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        # Keep database details out of HTTP responses.
        return jsonify({"message": "Could not complete Google registration. Please try again."}), 409
    return _issue_session(user), 201


@google_signin_bp.post("/google/link")
@jwt_required(locations=["headers"])
def link_google():
    if get_jwt().get("role") != "passenger":
        return jsonify({"message": "Passenger access required."}), 403

    identity, error = _verified_request()
    if error is not None:
        return error

    user = db.session.get(User, int(get_jwt_identity()))
    if not user:
        return jsonify({"message": "Account not found."}), 404
    if user.email.lower() != identity["email"]:
        return jsonify({"message": "Google email must match your current Pulse account."}), 403
    other = GoogleIdentity.query.filter_by(
        google_subject=identity["google_subject"],
    ).first()
    if other and other.user_id != user.id:
        return jsonify({"message": "This Google account is already linked elsewhere."}), 409
    if user.google_identity and user.google_identity.google_subject != identity["google_subject"]:
        return jsonify({"message": "This Pulse account already has a different Google login."}), 409
    if not other:
        db.session.add(GoogleIdentity(google_subject=identity["google_subject"], user_id=user.id))
        db.session.commit()
    return jsonify({"message": "Google sign-in linked to this Pulse account."})


@google_signin_bp.post("/google/delete")
@jwt_required(locations=["headers"])
def delete_google_account():
    """Google-only accounts can delete without an impossible password."""
    if get_jwt().get("role") != "passenger":
        return jsonify({"message": "Passenger access required."}), 403
    identity, error = _verified_request()
    if error is not None:
        return error
    user = db.session.get(User, int(get_jwt_identity()))
    if not user or not user.google_identity or user.google_identity.google_subject != identity["google_subject"]:
        return jsonify({"message": "Google reauthentication required."}), 403

    # Keep deletion in line with existing password-account deletion.
    from models import Transaction, Trip, Card
    Transaction.query.filter_by(user_id=user.id).delete()
    Trip.query.filter_by(user_id=user.id).delete()
    Card.query.filter_by(user_id=user.id).delete()
    db.session.delete(user.google_identity)
    db.session.delete(user)
    db.session.commit()
    response = jsonify({"message": "Account deleted."})
    unset_jwt_cookies(response)
    response.headers["Cache-Control"] = "no-store"
    return response
