package blob

// StorageReserve : 1/StorageReserve du stockage n'est ouvert qu'aux nouveaux venus
// (environ 34 adresses IPv4 remplissaient les 200 Gio et fermaient le
// service à tous). Avec 200 Gio : 25 Gio, au moins 12 nouvelles adresses pour les prendre.
const StorageReserve = 8

// StorageLimit : place utilisable sous storageMax : toute pour un nouveau venu (newcomer), sinon
// sans la réserve (dont les fichiers de la messagerie, agrandissements et pièces des salons).
func StorageLimit(storageMax int64, newcomer bool) int64 {
	if newcomer {
		return storageMax
	}
	return storageMax - storageMax/StorageReserve
}
