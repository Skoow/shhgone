CREATE TABLE comptes(
  h BLOB PRIMARY KEY CHECK(typeof(h)='blob' AND length(h)=16),
  p_empreinte BLOB NOT NULL CHECK(typeof(p_empreinte)='blob' AND length(p_empreinte)=32),
  pseudo_jour INTEGER NOT NULL CHECK(typeof(pseudo_jour)='integer' AND pseudo_jour >= 0 AND pseudo_jour % 86400 = 0),
  v_r BLOB NOT NULL CHECK(typeof(v_r)='blob' AND length(v_r)=32),
  env_r BLOB NOT NULL CHECK(typeof(env_r)='blob' AND length(env_r)=60),
  blob_profil BLOB NOT NULL CHECK(typeof(blob_profil)='blob' AND length(blob_profil) IN (4141,16429,65581,262189)),
  gen_profil INTEGER NOT NULL CHECK(gen_profil >= 0),
  blob_prive BLOB NOT NULL CHECK(typeof(blob_prive)='blob' AND length(blob_prive) IN (4141,16429,65581,262189)),
  gen_prive INTEGER NOT NULL CHECK(gen_prive >= 0),
  cree_jour INTEGER NOT NULL CHECK(typeof(cree_jour)='integer' AND cree_jour >= 0 AND cree_jour % 86400 = 0),
  vu_mois INTEGER NOT NULL CHECK(typeof(vu_mois)='integer' AND vu_mois >= 0 AND strftime('%d %H:%M:%S', vu_mois, 'unixepoch') = '01 00:00:00'),
  p_exact BLOB CHECK(p_exact IS NULL OR (typeof(p_exact)='blob' AND length(p_exact)=32)),
  pseudo_jour2 INTEGER NOT NULL DEFAULT 0 CHECK(typeof(pseudo_jour2)='integer' AND pseudo_jour2 >= 0 AND pseudo_jour2 % 86400 = 0),
  pseudo_jour3 INTEGER NOT NULL DEFAULT 0 CHECK(typeof(pseudo_jour3)='integer' AND pseudo_jour3 >= 0 AND pseudo_jour3 % 86400 = 0)) WITHOUT ROWID;
CREATE UNIQUE INDEX comptes_p_empreinte ON comptes(p_empreinte);
CREATE UNIQUE INDEX comptes_v_r ON comptes(v_r);
CREATE TABLE passkeys(
  cred_id BLOB PRIMARY KEY CHECK(typeof(cred_id)='blob' AND length(cred_id) BETWEEN 1 AND 1023),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  cle_pub BLOB NOT NULL CHECK(typeof(cle_pub)='blob' AND length(cle_pub) BETWEEN 1 AND 1024),
  alg INTEGER NOT NULL CHECK(alg IN (-7,-8,-257)),
  be INTEGER NOT NULL CHECK(be IN (0,1)),
  etiquette BLOB CHECK(etiquette IS NULL OR (typeof(etiquette)='blob' AND length(etiquette)=64)),
  ajoutee_mois INTEGER NOT NULL CHECK(typeof(ajoutee_mois)='integer' AND ajoutee_mois >= 0 AND strftime('%d %H:%M:%S', ajoutee_mois, 'unixepoch') = '01 00:00:00'),
  sign_count INTEGER NOT NULL DEFAULT 0 CHECK(typeof(sign_count)='integer' AND sign_count BETWEEN 0 AND 4294967295)) WITHOUT ROWID;
CREATE INDEX passkeys_h ON passkeys(h);
CREATE TABLE enveloppes(
  cred_id BLOB NOT NULL REFERENCES passkeys(cred_id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK(typeof(n)='integer' AND n BETWEEN 0 AND 3),
  env BLOB NOT NULL CHECK(typeof(env)='blob' AND length(env)=60),
  PRIMARY KEY(cred_id, n)) WITHOUT ROWID;
CREATE TABLE sessions(
  t_v BLOB PRIMARY KEY CHECK(typeof(t_v)='blob' AND length(t_v)=32),
  sid BLOB NOT NULL CHECK(typeof(sid)='blob' AND length(sid)=16),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  etiquette BLOB CHECK(etiquette IS NULL OR (typeof(etiquette)='blob' AND length(etiquette)=64)),
  cree_mois INTEGER NOT NULL CHECK(typeof(cree_mois)='integer' AND cree_mois >= 0 AND strftime('%d %H:%M:%S', cree_mois, 'unixepoch') = '01 00:00:00'),
  expire_jour INTEGER NOT NULL CHECK(typeof(expire_jour)='integer' AND expire_jour >= 0 AND expire_jour % 86400 = 0),
  persistante INTEGER NOT NULL CHECK(persistante IN (0,1)),
  par_recup INTEGER NOT NULL CHECK(par_recup IN (0,1)),
  cred BLOB CHECK(cred IS NULL OR (typeof(cred)='blob' AND length(cred) BETWEEN 1 AND 1023))) WITHOUT ROWID;
CREATE UNIQUE INDEX sessions_sid ON sessions(sid);
CREATE INDEX sessions_h ON sessions(h);
CREATE TABLE bannis(
  id BLOB PRIMARY KEY CHECK(typeof(id)='blob' AND length(id)=8),
  debut_jour INTEGER NOT NULL CHECK(typeof(debut_jour)='integer' AND debut_jour >= 0 AND debut_jour % 86400 = 0),
  motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 10),
  salons_fermes INTEGER NOT NULL CHECK(salons_fermes >= 0),
  p_exact BLOB CHECK(p_exact IS NULL OR (typeof(p_exact)='blob' AND length(p_exact)=32))) WITHOUT ROWID;
CREATE INDEX bannis_p_exact ON bannis(p_exact);
CREATE TABLE bannis_passkeys(
  cred_e BLOB PRIMARY KEY CHECK(typeof(cred_e)='blob' AND length(cred_e)=32),
  id BLOB NOT NULL REFERENCES bannis(id) ON DELETE CASCADE,
  cle_pub BLOB CHECK(cle_pub IS NULL OR (typeof(cle_pub)='blob' AND length(cle_pub) BETWEEN 1 AND 1024)),
  alg INTEGER CHECK(alg IS NULL OR alg IN (-7,-8,-257)),
  be INTEGER CHECK(be IS NULL OR be IN (0,1)),
  CHECK((cle_pub IS NULL) = (alg IS NULL) AND (alg IS NULL) = (be IS NULL))) WITHOUT ROWID;
CREATE INDEX bannis_passkeys_id ON bannis_passkeys(id);
CREATE TABLE comptes_pass(
  q BLOB PRIMARY KEY CHECK(typeof(q)='blob' AND length(q)=32),
  h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE) WITHOUT ROWID;
CREATE INDEX comptes_pass_h ON comptes_pass(h);
