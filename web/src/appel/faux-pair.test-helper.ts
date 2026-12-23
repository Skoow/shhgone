// Faux WebRTC pour les tests des appels : pistes, flux et RTCPeerConnection simulés.
import { MORCEAU } from "../salon/appel";

export type Piste = { kind: "audio" | "video"; enabled: boolean; arretee: boolean; face?: string; onended: (() => void) | null; stop(): void };
export const piste = (kind: "audio" | "video", face?: string): Piste => ({
  kind,
  enabled: true,
  arretee: false,
  face,
  onended: null,
  stop() {
    this.arretee = true;
  },
});
export class FauxFlux {
  pistes: Piste[] = [];
  constructor(p: Piste[] = []) {
    this.pistes = p;
  }
  getTracks = () => [...this.pistes];
  getAudioTracks = () => this.pistes.filter((p) => p.kind === "audio");
  getVideoTracks = () => this.pistes.filter((p) => p.kind === "video");
  addTrack = (p: Piste) => void this.pistes.push(p);
  removeTrack = (p: Piste) => void (this.pistes = this.pistes.filter((x) => x !== p));
}

export const HOTE = "candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host";
export const RELAIS = "candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 0.0.0.0 rport 0";
/** Le même tel que le donne un navigateur : `raddr` porte notre adresse IP publique. */
export const RELAIS_BRUT = RELAIS.replace("0.0.0.0 rport 0", "198.51.100.77 rport 61234");

export class FauxPC {
  static toutes: FauxPC[] = [];
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  connectionState = "new";
  fermee = false;
  candidats: RTCIceCandidateInit[] = [];
  transceivers: { sender: { track: unknown; replaceTrack(t: unknown): Promise<void>; getParameters(): { encodings: { maxBitrate?: number }[] }; setParameters(p: unknown): Promise<void>; debit?: number }; receiver: { track: { kind: string } }; direction: string; codecs?: RTCRtpCodec[]; setCodecPreferences(c: RTCRtpCodec[]): void }[] = [];
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  ontrack: ((e: { track: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  constructor(readonly config: RTCConfiguration) {
    FauxPC.toutes.push(this);
  }
  #transceiver(kind: string, track: unknown, direction: string) {
    const t = {
      sender: {
        track,
        debit: undefined as number | undefined,
        async replaceTrack(x: unknown) {
          t.sender.track = x;
        },
        getParameters: () => ({ encodings: [{}] as { maxBitrate?: number }[] }),
        async setParameters(p: unknown) {
          t.sender.debit = (p as { encodings: { maxBitrate?: number }[] }).encodings[0]?.maxBitrate;
        },
      },
      receiver: { track: { kind } },
      direction,
      codecs: undefined as RTCRtpCodec[] | undefined,
      setCodecPreferences(c: RTCRtpCodec[]) {
        t.codecs = c;
      },
    };
    this.transceivers.push(t);
    return t;
  }
  addTransceiver(t: string | Piste, init: { direction: string }) {
    return this.#transceiver(typeof t === "string" ? t : t.kind, typeof t === "string" ? null : t, init.direction);
  }
  getTransceivers = () => this.transceivers;
  #sdp(role: string) {
    // Un SDP plus long qu'un morceau, avec un candidat d'hôte qui ne doit jamais partir.
    const lignes = ["v=0", `a=setup:${role}`, "a=fingerprint:sha-256 AA:BB", "m=audio 9 UDP/TLS/RTP/SAVPF 111", `a=${HOTE}`, `a=${RELAIS_BRUT}`, "m=video 9 UDP/TLS/RTP/SAVPF 96"];
    for (let i = 0; lignes.join("\r\n").length < MORCEAU + 500; i++) lignes.push(`a=rtpmap:${i} codec/90000`);
    return lignes.join("\r\n") + "\r\n";
  }
  createOffer = async () => ({ type: "offer", sdp: this.#sdp("actpass") });
  createAnswer = async () => ({ type: "answer", sdp: this.#sdp("active") });
  async setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d;
    this.onicecandidate?.({ candidate: { candidate: HOTE, sdpMid: "0", sdpMLineIndex: 0 } });
    this.onicecandidate?.({ candidate: { candidate: RELAIS_BRUT, sdpMid: "0", sdpMLineIndex: 0 } });
    this.onicecandidate?.({ candidate: null });
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remoteDescription = d;
    if (d.type === "offer") {
      this.#transceiver("audio", null, "recvonly");
      this.#transceiver("video", null, "recvonly");
    }
  }
  async addIceCandidate(c: RTCIceCandidateInit) {
    this.candidats.push(c);
  }
  close() {
    this.fermee = true;
  }
  /** Statistiques rendues par getStats (énergie audio : « qui parle ») ; `statsKo` : getStats échoue. */
  stats: Record<string, unknown>[] = [];
  statsKo = false;
  getStats = async () => {
    if (this.statsKo) throw new Error("stats");
    return new Map(this.stats.map((s, i) => [String(i), s]));
  };
  etat(s: string) {
    this.connectionState = s;
    this.onconnectionstatechange?.();
  }
}
