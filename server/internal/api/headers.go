package api

import "net/http"

// securityHeaders : en-têtes de la spec §10, posés sur toutes les réponses
// Trusted Types : toute chaîne brute donnée à un point d'injection de script
// est refusée ; seules deux politiques existent, celle des gabarits de Svelte et « shhdrop »
// (web/src/app/trusted.ts : nos fichiers de assets/ et les Blob de cette origine).
// Cache-Control: no-store par défaut : exigé pour /api/* et le HTML (bfcache, spec §21), gardé
// pour tout fichier du site dont le nom ne porte pas d'empreinte. Seule exception, posée par
// le gestionnaire des fichiers du site (cmd/shhdrop/static.go, immutableAsset) : les fichiers
// à empreinte de /assets/ (contenu fixe sous ce nom), en cache un an.
// worker-src blob: (seul) : les Workers d'Argon2id et de la preuve anti-robot sont lancés depuis
// un Blob dont les octets viennent d'un fetch avec `integrity` (web/src/engine/source.verified.ts,
// web/src/captcha/pow-source.verified.ts) ; new Worker(url) n'a pas de contrôle d'intégrité
// (spec §28.3). Plus aucun Worker n'est lancé sur un fichier : 'self' retiré, un script injecté
// ne peut plus lancer un fichier du site comme Worker.
// connect-src … blob: : Chrome (156) relit lui-même une image blob: qu'il ne sait pas décoder
// (HEIC) et la CSP bloquait cette relecture. Une adresse blob: ne désigne
// que des données déjà présentes dans la page : rien ne peut sortir par là.
var securityHeaders = [][2]string{
	{"Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; " +
		"img-src 'self' blob:; media-src 'self' blob:; connect-src 'self' blob:; worker-src blob:; frame-src 'none'; " +
		"object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types svelte-trusted-html shhdrop"},
	{"Referrer-Policy", "no-referrer"},
	{"X-Content-Type-Options", "nosniff"},
	// X-Frame-Options: DENY double frame-ancestors 'none' (ceinture et bretelles) : un très vieux
	// navigateur sans CSP niveau 2 ne cadre pas non plus les pages qui détiennent des clés.
	{"X-Frame-Options", "DENY"},
	// Micro et caméra : jamais demandés par le site (les appels sont dans l'app).
	// Tout est refusé explicitement : fonctions puissantes inutilisées, qui
	// valent sinon « self » et serviraient à un script injecté (capture d'écran, lecture du
	// presse-papiers, périphériques, capteurs). clipboard-write, web-share, screen-wake-lock,
	// fullscreen restent à leur défaut (self) : utilisés ou prévus (§37.9). Passkeys du compte
	// (conception du compte par passkey §6.5) : publickey-credentials-create et -get posés
	// explicitement à self (le défaut aujourd'hui, mais un changement de défaut ne doit rien
	// ouvrir ni fermer en silence).
	{"Permissions-Policy", "microphone=(), camera=(), publickey-credentials-create=(self), publickey-credentials-get=(self), " + deniedFeatures},
	{"Cross-Origin-Opener-Policy", "same-origin"},
	{"Cross-Origin-Resource-Policy", "same-origin"},
	{"Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload"},
	{"Cache-Control", "no-store"},
}

// deniedFeatures : fonctions refusées sur toutes les pages (spec §10).
const deniedFeatures = "geolocation=(), display-capture=(), clipboard-read=(), usb=(), serial=(), hid=(), " +
	"payment=(), gyroscope=(), accelerometer=(), magnetometer=(), midi=(), " +
	"xr-spatial-tracking=()"

// withHeaders : en-têtes communs.
func withHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		for _, kv := range securityHeaders {
			h.Set(kv[0], kv[1])
		}
		next.ServeHTTP(w, r)
	})
}
