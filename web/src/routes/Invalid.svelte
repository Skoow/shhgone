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
</script>

<div class="invalid" data-invalid={kind}>
  <CarteMessage
    data-status={kind}
    ecran={kind === "incomplete" ? "incomplete" : "invalid"}
    icone={kind === "corrupt" ? ShieldAlert : Link2}
    ton={kind === "corrupt" ? "danger" : "accent"}
    titre={t(kind === "invalid" ? "invalid" : kind === "incomplete" ? "incomplete" : kind === "corrupt" ? "corrupt" : kind === "egress" ? "egress" : kind === "moderated" ? "moderated" : "lost")}
    lignes={[t(kind === "invalid" ? "invalid.hint" : kind === "incomplete" ? "incomplete.hint" : kind === "corrupt" ? "corrupt.hint" : kind === "egress" ? "egress.hint" : kind === "moderated" ? "moderated.hint" : limit ? "lost.limit" : "lost.hint")]}
  >
    {#if kind === "invalid" && demo}<p class="demo-note">{demo.invalidLinkNote}</p>{/if}
    {#snippet actions()}<a class="send" href={href("/")} onclick={(e) => followLink(e, "/")}>{t("invalid.send")}</a>{/snippet}
  </CarteMessage>
</div>
