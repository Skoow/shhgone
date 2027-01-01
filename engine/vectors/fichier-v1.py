"""Vecteurs du fichier d'une conversation (engine/core/src/fichier.rs), écrits sans le moteur.

python3 -I engine/vectors/fichier-v1.py > engine/vectors/fichier-v1.json   (paquet `cryptography`)
"""
import base64
import hashlib
import hmac
import json
import sys

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

CHUNK, SEG, ENTETE = 65_536, 64, 48
PALIERS = [1, 16, 80, 160, 400, 800, 1600, 4000, 8000, 16385, 32769, 49153]


def sha(b):
    return hashlib.sha256(b).digest()


def hkdf(ikm, info):
    prk = hmac.digest(bytes(32), ikm, "sha256")
    return hmac.digest(prk, info + b"\x01", "sha256")


def nonce(i, dernier):
    return bytes(3) + i.to_bytes(8, "big") + bytes([dernier])


def cas(nom, mime, taille):
    r, k = sha(b"shhgone/vecteurs/fichier-v1/r"), sha(b"shhgone/vecteurs/fichier-v1/k")
    clair = (bytes(i // 7 % 251 for i in range(7 * 251)) * (taille // 1757 + 1))[:taille]
    palier = next(b for b in PALIERS if taille <= (b - 1) * CHUNK)
    entete = b"SHH2\x02" + bytes(11) + hmac.digest(r, b"shhdrop/v2/engagement", "sha256")
    aes = AESGCM(hkdf(k, b"shhdrop/v2/element"))
    json_ = (
        '{"v":2,"rights":"enregistrer","items":[{"kind":"file","name":%s,"mime":%s,"size":%d,"offset":0,"k":"%s"}]}'
        % (
            json.dumps(nom, ensure_ascii=False),
            json.dumps(mime, ensure_ascii=False),
            taille,
            base64.urlsafe_b64encode(k).decode().rstrip("="),
        )
    ).encode()
    fin = bytes(CHUNK - 4 - len(json_)) + json_ + len(json_).to_bytes(4, "big")
    fin = AESGCM(hkdf(r, b"shhdrop/v2/contenu")).encrypt(nonce(palier - 1, 1), fin, entete)
    segments = []
    n_seg = -(-palier // SEG)
    for n in range(n_seg):
        s = entete if n == 0 else b""
        for g in range(n * SEG, (n + 1) * SEG):
            m = clair[g * CHUNK : (g + 1) * CHUNK]
            if m:
                s += aes.encrypt(nonce(g, 0), m.ljust(CHUNK, b"\0"), b"shhdrop/v2/element-ad")
        f = fin if n == n_seg - 1 else b""
        segments.append(
            {
                "taille": (ENTETE if n == 0 else 0) + min(palier - n * SEG, SEG) * (CHUNK + 16),
                "debut": len(s),
                "sha256_debut": sha(s).hex(),
                "sha256_fin": sha(f).hex(),
            }
        )
    return {
        "nom": nom,
        "mime": mime,
        "taille": taille,
        "r": r.hex(),
        "k": k.hex(),
        "palier": palier,
        "segments": segments,
    }


CAS = [
    ("plan.pdf", "application/pdf", 0),
    ("a", "", 1),
    ('é "\\/\b\f\n\r\t\x01\x1f\x7f\u2028 😀', "image/jpeg", CHUNK),
    ("palier plein", "video/mp4", 15 * CHUNK),
    ("palier suivant", "video/mp4", 15 * CHUNK + 1),
    ("deux segments", "video/mp4", 5 * (1 << 20) + 3),
]
json.dump(
    {
        "about": "Fichier d'une conversation, par segments. Clair : octet i = (i // 7) % 251. Le segment est "
        "`debut` octets (en-tête compris, sha256_debut), du bourrage au hasard, puis, pour le dernier, le "
        "morceau du manifeste (65 552 octets, sha256_fin). Écrit par fichier-v1.py, sans le moteur.",
        "cas": [cas(*c) for c in CAS],
    },
    sys.stdout,
    ensure_ascii=False,
    indent=2,
)
print()
