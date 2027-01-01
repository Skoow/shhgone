"""Vecteurs de l'âge d'une identité (engine/salon/src/demande.rs, lire_age ; server/internal/annuaire/signature.go), écrits sans le
moteur ni le serveur.

python3 -I engine/vectors/age-v1.py > engine/vectors/age-v1.json   (paquet `cryptography`)
"""
import json
import sys

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

GRAINE, IK, AUTRE = bytes(range(32)), bytes([0x11]) * 32, bytes([0x22]) * 32
cle = Ed25519PrivateKey.from_private_bytes(GRAINE)


def signer(c, ik, mois, etiquette=b"shhgone/v1/age"):
    m = mois.to_bytes(4, "big")
    return m + c.sign(etiquette + ik + m)


def octet(o, i):
    return o[:i] + bytes([o[i] ^ 1]) + o[i + 1 :]


bon = signer(cle, IK, 684)
refus = {
    "autre_identite": signer(cle, AUTRE, 684),
    "autre_mois": octet(bon, 3),
    "signature": octet(bon, 67),
    "autre_cle": signer(Ed25519PrivateKey.from_private_bytes(AUTRE), IK, 684),
    "etiquette_entree": signer(cle, IK, 684, b"shhgone/v1/annuaire"),
    "court": bon[:-1],
    "long": bon + b"\0",
    "vide": b"",
}
json.dump(
    {
        "serveur_graine": GRAINE.hex(),
        "serveur_cle": cle.public_key().public_bytes_raw().hex(),
        "ik": IK.hex(),
        "cas": [{"mois": m, "octets": signer(cle, IK, m).hex()} for m in (1, 684, 2**32 - 1)],
        "refus": [{"nom": n, "octets": o.hex()} for n, o in refus.items()],
    },
    sys.stdout,
    indent=2,
    ensure_ascii=False,
)
print()
