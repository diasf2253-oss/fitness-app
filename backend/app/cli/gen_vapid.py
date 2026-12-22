"""Generate a VAPID key pair for push notifications (rest-over alerts).

    python -m app.cli.gen_vapid

Prints two lines to paste into backend/.env (and the Vercel env vars):
VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. Use a separate pair per environment
(staging, production). The private key is a secret — never commit it.
Rotating it means every device has to switch rest alerts on again.
"""
import base64

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def generate() -> tuple[str, str]:
    key = ec.generate_private_key(ec.SECP256R1())
    private = _b64(key.private_numbers().private_value.to_bytes(32, "big"))
    public = _b64(key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))
    return public, private


if __name__ == "__main__":
    pub, priv = generate()
    print(f"VAPID_PUBLIC_KEY={pub}")
    print(f"VAPID_PRIVATE_KEY={priv}")
