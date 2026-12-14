import secrets
import hashlib
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
password_hasher = PasswordHasher()
def hash_password(password: str):
    return password_hasher.hash(password)
def verify_password(password: str, hashed_password: str):
    try:
        return password_hasher.verify(hashed_password, password)
    except VerifyMismatchError:
        return False
def generate_token():
    return secrets.token_urlsafe(32)
def hash_token(token: str):
    return hashlib.sha256(token.encode()).hexdigest()