#!/usr/bin/env python3
"""Date de chaque dépendance de Gradle nommée par android/gradle/verification-metadata.xml.

Échoue si l'une est introuvable ou publiée depuis moins de 7 jours.
"""
import concurrent.futures, datetime, email.utils, pathlib, sys, urllib.request
import xml.etree.ElementTree as ET

DEPOTS = ("https://dl.google.com/dl/android/maven2", "https://repo.maven.apache.org/maven2",
          "https://plugins.gradle.org/m2", "https://storage.googleapis.com/download.flutter.io")
NS = {"v": "https://schema.gradle.org/dependency-verification"}


def date(composant):
    g, n, v = (composant.get(x) for x in ("group", "name", "version"))
    fichiers = [a.get("name") for a in composant.findall("v:artifact", NS)]
    for depot in DEPOTS:
        for f in fichiers:
            url = f"{depot}/{g.replace('.', '/')}/{n}/{v}/{f}"
            try:
                with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30) as r:
                    return f"{g}:{n}:{v}", email.utils.parsedate_to_datetime(r.headers["Last-Modified"]), depot
            except urllib.error.HTTPError:
                continue
    return f"{g}:{n}:{v}", None, "introuvable"


fiche = pathlib.Path(__file__).parents[1] / "android/gradle/verification-metadata.xml"
composants = ET.parse(fiche).getroot().findall(".//v:component", NS)
limite = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=7)
mauvais = 0
with concurrent.futures.ThreadPoolExecutor(16) as e:
    for nom, d, depot in e.map(date, composants):
        mauvais += (trop := d is None or d > limite)
        print(f"{d:%Y-%m-%d}" if d else "?", nom, depot.split("/")[2] if d else depot, "<-- REFUSÉ" if trop else "")
print(f"{len(composants)} dépendances, {mauvais} refusées")
sys.exit(mauvais > 0)
