CREATE TABLE annuaire(
  h BLOB PRIMARY KEY REFERENCES comptes(h) ON DELETE CASCADE CHECK(typeof(h)='blob' AND length(h)=16),
  cle_recherche BLOB CHECK(cle_recherche IS NULL OR (typeof(cle_recherche)='blob' AND length(cle_recherche)=32)),
  ik BLOB NOT NULL CHECK(typeof(ik)='blob' AND length(ik)=32),
  cle_demandes BLOB NOT NULL CHECK(typeof(cle_demandes)='blob' AND length(cle_demandes)=1216),
  cert_cle BLOB NOT NULL CHECK(typeof(cert_cle)='blob' AND length(cert_cle)=64),
  boite BLOB NOT NULL CHECK(typeof(boite)='blob' AND length(boite)=16),
  jour_cle INTEGER NOT NULL CHECK(typeof(jour_cle)='integer' AND jour_cle >= 0 AND jour_cle % 86400 = 0),
  pseudo_affiche TEXT CHECK(pseudo_affiche IS NULL OR (typeof(pseudo_affiche)='text' AND length(CAST(pseudo_affiche AS BLOB)) BETWEEN 2 AND 24)),
  canon TEXT CHECK(canon IS NULL OR (typeof(canon)='text' AND length(CAST(canon AS BLOB)) BETWEEN 2 AND 48)),
  CHECK((pseudo_affiche IS NULL) = (canon IS NULL) AND (pseudo_affiche IS NULL OR cle_recherche IS NOT NULL))) WITHOUT ROWID;
CREATE UNIQUE INDEX annuaire_cle_recherche ON annuaire(cle_recherche);
CREATE INDEX annuaire_canon ON annuaire(canon);
CREATE INDEX annuaire_suggestions ON annuaire(substr(canon, 1, 3), length(pseudo_affiche), lower(pseudo_affiche), canon, pseudo_affiche)
  WHERE canon IS NOT NULL;
CREATE UNIQUE INDEX annuaire_boite ON annuaire(boite);
CREATE TABLE kp(
  h BLOB NOT NULL REFERENCES annuaire(h) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND 19),
  kp BLOB NOT NULL CHECK(typeof(kp)='blob' AND length(kp) BETWEEN 2432 AND 4096),
  dernier_recours INTEGER NOT NULL CHECK(dernier_recours IN (0,1)),
  PRIMARY KEY(h, n)) WITHOUT ROWID;
CREATE UNIQUE INDEX kp_dernier_recours ON kp(h) WHERE dernier_recours=1;
CREATE TABLE kp_pris(
  h BLOB NOT NULL REFERENCES annuaire(h) ON DELETE CASCADE,
  e BLOB NOT NULL CHECK(typeof(e)='blob' AND length(e)=32),
  PRIMARY KEY(h, e)) WITHOUT ROWID;
CREATE TABLE annuaire_cles(
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % 86400 = 0),
  sorte INTEGER NOT NULL CHECK(sorte IN (1,2)),
  sk BLOB NOT NULL CHECK(typeof(sk)='blob' AND length(sk) BETWEEN 1 AND 2048),
  PRIMARY KEY(jour, sorte)) WITHOUT ROWID;
CREATE TABLE demandes(
  boite BLOB NOT NULL REFERENCES annuaire(boite) ON DELETE CASCADE ON UPDATE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND 9007199254740991),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % 86400 = 0),
  blob BLOB NOT NULL CHECK(typeof(blob)='blob' AND length(blob)=16384),
  PRIMARY KEY(boite, jour, n)) WITHOUT ROWID;
CREATE INDEX demandes_jour ON demandes(jour);
