# Rapport de Transparence — Privixa

**Période** : [Année — à compléter]
**Publié le** : [Date — à compléter]

---

## Introduction

Ce rapport de transparence décrit les demandes légales reçues par Privixa au cours de la période couverte, ainsi que ce que nous pouvons techniquement fournir et ce qui est techniquement impossible à fournir en raison de l'architecture zéro-connaissance de notre service.

---

## 1. Demandes légales reçues

| Type de demande | Nombre reçu | Nombre honoré |
|-----------------|-------------|---------------|
| Réquisitions judiciaires françaises | 0 | 0 |
| Demandes d'entraide internationale | 0 | 0 |
| Injonctions de retrait de contenu | 0 | 0 |
| **Total** | **0** | **0** |

---

## 2. Ce que nous pouvons techniquement fournir

En cas de réquisition légale valide (ordonnance judiciaire française), Privixa peut fournir uniquement :

- **Pseudonyme** de l'utilisateur (nom d'utilisateur choisi)
- **Clés publiques** cryptographiques (X25519, ML-KEM-768)
- **Token de notification push** APNS/FCM (lié à l'appareil, pas à l'identité réelle)
- **Date et heure de création du compte** (approximative)
- **Timestamp de dernière connexion** (arrondi à l'heure)
- **Liste des amis** : uniquement sous forme de hachages HMAC — sans les pseudonymes en clair associés, ces hachages ne sont pas directement exploitables

---

## 3. Ce que nous ne pouvons pas fournir — impossibilité technique

Les éléments suivants sont **techniquement impossibles à fournir**, quelle que soit la nature de la demande légale :

| Donnée | Raison technique |
|--------|-----------------|
| **Contenu des messages** | Chiffré E2EE (PQXDH + Double Ratchet) ; le serveur ne détient pas les clés de déchiffrement |
| **Historique des conversations** | Les messages en transit sont supprimés à la livraison ; aucune copie persistante |
| **Clés privées des utilisateurs** | Générées et stockées exclusivement sur les appareils des utilisateurs ; ne transitent jamais par le serveur |
| **Identité réelle** | Privixa ne collecte ni nom, ni prénom, ni numéro de téléphone, ni adresse e-mail |
| **Contacts téléphoniques** | Privixa n'accède pas au carnet d'adresses de l'appareil |
| **Données de localisation** | Privixa ne collecte aucune donnée GPS ou de géolocalisation |
| **Métadonnées précises** (qui parle à qui, quand exactement) | Le serveur voit uniquement le pseudonyme destinataire et l'heure arrondie à l'heure |

---

## 4. Contenu des notifications push

Les notifications push envoyées par Privixa sont **silencieuses** (data notifications). Elles ne contiennent pas de contenu déchiffré. Le seul élément transmis au service push (APNS/FCM) est un signal de réveil.

---

## 5. Processus de traitement des demandes légales

Toute réquisition doit être adressée à l'éditeur par voie officielle. Nous examinons chaque demande au regard de sa validité légale avant d'y répondre.

---

## 6. Informations complémentaires

Pour toute question, contactez : `dpo@privixa.app`

Politique de divulgation des vulnérabilités : [SECURITY.md](./SECURITY.md)
