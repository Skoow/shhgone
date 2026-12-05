#!/usr/bin/env python3
"""Produit v7-sans-bourrage.json (D42-99), indépendamment du moteur Rust, du site et du serveur.

    python3 -I engine/vectors/v7-sans-bourrage.py > engine/vectors/v7-sans-bourrage.json

Règles écrites ici à partir de la spécification (docs/conception/specs/2026-12-05-sans-bourrage.md),
sans reprendre le code des moteurs :
- taille réelle : ceil(fin des données / 64 Kio) + 1 morceaux, au plus le plus grand palier de la
  formule (32 769, 163 841, 327 681) ; au-delà de 2^53 - 1 : taille_invalide ;
- lecture : B est lisible pour une fin des données d s'il vaut le palier canonique (plus petit
  palier connu, gratuit ou payant, de capacité >= d + 64 Kio) ou la taille réelle de d, et
  1 <= B <= 491 521.
"""
import json

C = 65536
BUCKETS = [1, 16, 80, 160, 400, 800, 1600, 4000, 8000, 16385, 32769]
PAID = [81921, 163841, 327681, 491521]
ALL = BUCKETS + PAID
READ_MAX = PAID[-1]
MAX = {"gratuit": 32769, "plus": 163841, "pro": 327681}
MAX_SAFE = 2**53 - 1
GIB = 1 << 30


def ceil_div(a, b):
    return -(-a // b)


def exact(d, p):
    if d > MAX_SAFE:
        return {"error": "taille_invalide"}
    b = ceil_div(d, C) + 1
    if b > MAX[p]:
        return {"error": "trop_gros"}
    return {"bucket": b}


def canonical(d):
    for b in ALL:
        if d + C <= b * C:
            return b
    return None


def lisible(d, b):
    if d > MAX_SAFE or b < 1 or b > READ_MAX:
        return False
    return canonical(d) == b or ceil_div(d, C) + 1 == b


ends = sorted({
    0, 1, 3, C - 1, C, C + 1, 2 * C, 15 * C, 15 * C + 1, 63 * C, 64 * C, 64 * C + 1, 100_000,
    10 * 1048576 + 1, 400 * C - C, 2 * GIB - 1, 2 * GIB, 2 * GIB + 1, 5 * GIB, 10 * GIB, 10 * GIB + 1,
    20 * GIB, 20 * GIB + 1, 30 * GIB, 30 * GIB + 1, MAX_SAFE, MAX_SAFE + 1,
})

exact_cases = []
for d in ends:
    for p in ("gratuit", "plus", "pro"):
        exact_cases.append({"data_end": d, "palier": p, **exact(d, p)})

lisible_cases = []
for d in ends:
    cands = {0, 1, 2, 16, 17, 80, 81, READ_MAX, READ_MAX + 1}
    if d <= MAX_SAFE:
        e = ceil_div(d, C) + 1
        cands |= {e - 1, e, e + 1}
        c = canonical(d)
        if c is not None:
            cands |= {c - 1, c, c + 1}
    for b in sorted(x for x in cands if 0 <= x < 2**32):
        lisible_cases.append({"data_end": d, "bucket": b, "ok": lisible(d, b)})

out = {
    "description": (
        "D42-99, partages sans bourrage : taille réelle d'un nouveau partage "
        "(exact_bucket : ceil(fin des données / 64 Kio) + 1 morceaux, au plus le plus grand "
        "palier de la formule) et nombres de morceaux acceptés par un lecteur (bucket_lisible : "
        "palier canonique parmi tous les paliers connus, ou taille réelle ; 1 à read_max_bucket). "
        "Calculé par engine/vectors/v7-sans-bourrage.py (Python, indépendant des moteurs) ; "
        "rejoué par le moteur Rust (tests/sans_bourrage.rs), le site (sans-bourrage.test.ts, "
        "pure.ts et WebAssembly) et le serveur Go (internal/share). Les apps (D42-20) doivent "
        "donner les mêmes résultats."
    ),
    "read_max_bucket": READ_MAX,
    "max_bucket": MAX,
    "exact_bucket": exact_cases,
    "bucket_lisible": lisible_cases,
}
print(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True))
