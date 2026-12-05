#!/usr/bin/env python3
"""Produit v8-empaquetage.json, indépendamment du moteur Rust, du site et du serveur.

    python3 -I engine/vectors/v8-empaquetage.py > engine/vectors/v8-empaquetage.json

Empaquetage contigu (décision du propriétaire du 6 décembre 2026, campagne d'essais, n° 23 :
« 2 Go = 2 Go de fichiers quel que soit leur nombre » ; spec §41.14). Règles écrites ici à partir
de la spécification, sans reprendre le code des moteurs :
- un élément de n octets occupe ceil(n / 64 Kio) morceaux consécutifs à partir de son premier
  morceau `first`, n'importe où ; une pièce (plage envoyée en une requête) par segment de
  64 morceaux touché : {seg, from (morceau dans le segment), chunks} ;
- au-delà de 2^53 - 1 octets : taille_invalide ; fin au-delà des morceaux de données de la
  formule (32 768, 163 840, 327 680 : 2, 10, 20 Gio) : trop_gros ;
- une liste de fichiers tient dans une formule si la somme des ceil(n / 64 Kio) est au plus ses
  morceaux de données (chunks_needed).
"""
import json

C = 65536
SEG = 64
MAX_SAFE = 2**53 - 1
GIB = 1 << 30
DATA_CHUNKS = {"gratuit": 32768, "plus": 163840, "pro": 327680}


def ceil_div(a, b):
    return -(-a // b)


def pieces(size, first, p):
    if size > MAX_SAFE:
        return {"error": "taille_invalide"}
    end = first + ceil_div(size, C)
    if end > DATA_CHUNKS[p]:
        return {"error": "trop_gros"}
    out, a = [], first
    while a < end:
        seg = a // SEG
        z = min(end, (seg + 1) * SEG)
        out.append({"seg": seg, "from": a - seg * SEG, "chunks": z - a})
        a = z
    return {"pieces": out}


def needed(sizes):
    if any(n > MAX_SAFE for n in sizes):
        return {"error": "taille_invalide"}
    n = sum(ceil_div(s, C) for s in sizes)
    return {"chunks": n, "tient": {p: n <= d for p, d in DATA_CHUNKS.items()}}


PHOTO = 8_493_466  # 8,1 Mio : le cas du constat ENVOI-9 (130 morceaux)
sizes = [0, 1, C - 1, C, C + 1, 2 * C, 63 * C, 64 * C - 1, 64 * C, 64 * C + 1, 128 * C + 1, PHOTO]
firsts = [0, 1, 2, 63, 64, 65, 127, 200, 32_700, 32_767, 32_768]
piece_cases = []
for s in sizes:
    for f in firsts:
        piece_cases.append({"size": s, "first": f, "palier": "gratuit", **pieces(s, f, "gratuit")})
for p, d in DATA_CHUNKS.items():
    for s, f in [(1, d - 1), (1, d), (0, d), (0, d + 1), (C + 1, d - 2), (C + 1, d - 1),
                 (2 * GIB, 0), (2 * GIB, 1), (MAX_SAFE, 0), (MAX_SAFE + 1, 0)]:
        piece_cases.append({"size": s, "first": f, "palier": p, **pieces(s, f, p)})

lists = [
    [],
    [0],
    [1],
    [0, 1, C, C + 1],
    [PHOTO] * 200,
    [12_500_000] * 130,
    [9_000_000] * 180,
    [4 * 1048576 + 1] * 200,
    [2 * GIB],
    [2 * GIB + 1],
    [2 * GIB - 1, 1],
    [2 * GIB - 199 * C] + [C] * 199,
    [2 * GIB - 199 * C - 199] + [C + 1] * 199,
    [10 * GIB],
    [20 * GIB],
    [20 * GIB, 1],
    [MAX_SAFE],
    [MAX_SAFE + 1],
]
needed_cases = [{"sizes": l, **needed(l)} for l in lists]

out = {
    "description": (
        "Empaquetage contigu (décision du propriétaire du 6 décembre 2026, campagne d'essais, "
        "n° 23) : plages d'un élément placé à tout morceau (pieces : une par segment touché), "
        "morceaux d'une liste de fichiers (chunks_needed : somme des ceil(taille / 64 Kio)) et "
        "formules où elle tient (au plus data_chunks). Calculé par "
        "engine/vectors/v8-empaquetage.py (Python, indépendant des moteurs) ; rejoué par le "
        "moteur Rust (tests/empaquetage.rs), le site (empaquetage.test.ts, pure.ts et "
        "WebAssembly) et le serveur Go (internal/share). Les apps (D42-20) doivent donner les "
        "mêmes résultats. Remplace les trois cas place_invalide de v2.json."
    ),
    "data_chunks": DATA_CHUNKS,
    "pieces": piece_cases,
    "chunks_needed": needed_cases,
}
print(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True))
