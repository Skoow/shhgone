<script lang="ts">
  // Lien invalide, lien incomplet, retour impossible (UI §9.11, D42-22), contenu modifié en route
  // (texte fixe choisi par le client), limite de téléchargement du partage
  // (403 egress_limit), partage supprimé par l'administration (404 moderated, D42-77) : message unique pour
  // un lien inconnu (spec §5.2, avec la limite des retours : même navigateur seulement), retour à l'envoi,
  // dans la carte de message commune (ui/CarteMessage.svelte). En démo seulement, une
  // phrase explique pourquoi un lien de démo ouvert ailleurs est invalide (crochet getDemo,
  // jamais une chaîne du dictionnaire de production).
  import { getDemo } from "../app/demo-hooks";
  import { followLink, href } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import { Link2, ShieldAlert } from "../ui/Icon";
  import CarteMessage from "../ui/CarteMessage.svelte";

  /** limit : retour refusé par la limite des retours (20), sans ouverture restante. */
  type Props = { kind: "invalid" | "incomplete" | "return_lost" | "corrupt" | "egress" | "moderated"; limit?: boolean };
  let { kind, limit = false }: Props = $props();
  const demo = getDemo();
  // Titre court, sur une ligne (5 décembre) ; l'explication dans le corps, une idée par ligne.
  // Lien invalide : le message unique de la spec §5.2 (« Ce lien n'existe pas ou n'est plus
  // disponible ») ouvre le corps, quelle que soit la raison.
  const TITRE = {
    invalid: "invalid.title",
    incomplete: "incomplete",
    return_lost: "lost",
    corrupt: "corrupt.title",
    egress: "egress.title",
    moderated: "moderated.title",
  } as const;
  const CORPS = {
    invalid: ["invalid", "invalid.hint", "invalid.hint2"],
    incomplete: ["incomplete.hint", "incomplete.hint2", "incomplete.hint3"],
    return_lost: ["lost.hint", "invalid.redemander"],
    corrupt: ["corrupt", "corrupt.hint", "invalid.redemander"],
    egress: ["egress", "egress.hint", "invalid.redemander"],
    moderated: ["moderated", "moderated.hint"],
  } as const;
  const LOST_LIMIT = ["lost.limit", "invalid.redemander"] as const;
</script>

<div class="invalid" data-invalid={kind}>
  <CarteMessage
    data-status={kind}
    ecran={kind === "incomplete" ? "incomplete" : "invalid"}
    icone={kind === "corrupt" ? ShieldAlert : Link2}
    ton={kind === "corrupt" ? "danger" : "accent"}
    titre={t(TITRE[kind])}
    lignes={(kind === "return_lost" && limit ? LOST_LIMIT : CORPS[kind]).map((k) => t(k))}
  >
    {#if kind === "invalid" && demo}<p class="demo-note">{demo.invalidLinkNote}</p>{/if}
    {#snippet actions()}<a class="send" href={href("/send")} onclick={(e) => followLink(e, "/send")}>{t("invalid.send")}</a>{/snippet}
  </CarteMessage>
</div>
