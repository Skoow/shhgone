"""Touche, sur l'émulateur, ce que le système demande à la personne pendant outils/demarre.dart : la photo d'essai, puis les
permissions. Arguments : la commande adb."""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as E

QUOI = re.compile(r"(Photo taken on .*|essai\.jpg|While using the app|Allow)", re.I)
vus = set()
while True:
    time.sleep(1)
    subprocess.run([*sys.argv[1:], "shell", "uiautomator", "dump", "/data/local/tmp/ecran.xml"], capture_output=True)
    o = subprocess.run([*sys.argv[1:], "exec-out", "cat", "/data/local/tmp/ecran.xml"], capture_output=True).stdout
    try:
        noeuds = [n.attrib for n in E.fromstring(o).iter("node")]
    except E.ParseError:
        continue
    noms = [(n.get("text") or n.get("content-desc") or "", n["bounds"]) for n in noeuds]
    ecran = [x for x, _ in noms if x]
    if str(ecran) not in vus:
        vus.add(str(ecran))
        print("à l'écran :", ecran, flush=True)
    for nom, b in noms:
        if QUOI.fullmatch(nom):
            g, h, d, k = map(int, re.findall(r"\d+", b))
            print("touche", nom, b, flush=True)
            x, y = str((g + d) // 2), str((h + k) // 2)
            # Le sélecteur d'Android 7 n'ouvre rien à « input tap », qui ne se dit pas un doigt : l'écran de l'émulateur, si.
            for appuie in "10":
                subprocess.run([*sys.argv[1:], "emu", "event", "mouse", x, y, "0", appuie])
                time.sleep(0.1)
            time.sleep(2)
            break
