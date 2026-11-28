import type {
  CallTrack, CallTrackKind, ClientToServerMessage, SfuDescription, SfuOperation, SfuResponse,
} from "@cineroom/event-protocol";

interface Publication {
  kind: CallTrackKind;
  track: MediaStreamTrack;
}

export interface RemoteCallTrack extends CallTrack {
  stream: MediaStream;
}

function callPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
}

async function gatherLocalDescription(pc: RTCPeerConnection, type: SfuDescription["type"]): Promise<SfuDescription> {
  if (pc.iceGatheringState !== "complete") {
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", onChange);
        resolve();
      };
      const onChange = () => { if (pc.iceGatheringState === "complete") finish(); };
      const timer = window.setTimeout(finish, 4000);
      pc.addEventListener("icegatheringstatechange", onChange);
      onChange();
    });
  }
  const description = pc.localDescription;
  if (description?.type !== type || !description.sdp) throw new Error("Call negotiation did not produce a local description");
  return { type, sdp: description.sdp };
}

async function waitForConnection(pc: RTCPeerConnection): Promise<void> {
  if (pc.connectionState === "connected") return;
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      pc.removeEventListener("connectionstatechange", onChange);
      if (error) reject(error);
      else resolve();
    };
    const onChange = () => {
      if (pc.connectionState === "connected") finish();
      if (pc.connectionState === "failed" || pc.connectionState === "closed") finish(new Error("Media connection failed"));
    };
    const timer = window.setTimeout(() => finish(new Error("Timed out connecting to Cloudflare Realtime")), 10_000);
    pc.addEventListener("connectionstatechange", onChange);
    onChange();
  });
}

export class RoomCall {
  private readonly pending = new Map<string, (result: SfuResponse | Error) => void>();
  private sendPeer: RTCPeerConnection | null = null;
  private receivePeer: RTCPeerConnection | null = null;
  private announced = false;
  private closed = false;
  private queue = Promise.resolve();
  private catalogKey = "";
  private catalog: CallTrack[] = [];

  constructor(
    private readonly socket: WebSocket,
    private readonly onRemoteTracks: (tracks: RemoteCallTrack[]) => void,
    private readonly onError: (message: string) => void,
  ) {}

  respond(requestId: string, result?: SfuResponse, error?: string) {
    this.pending.get(requestId)?.(error ? new Error(error) : result ?? {});
  }

  publish(publications: Publication[]) {
    this.enqueue(async () => {
      this.sendPeer?.close();
      if (this.announced) {
        await this.request({ action: "unpublish" });
        this.announced = false;
      }

      const active = publications.filter(({ track }) => track.readyState === "live");
      if (!active.length) return;
      const pc = callPeerConnection();
      this.sendPeer = pc;
      try {
        const transceivers = active.map(({ kind, track }) => ({
          kind,
          transceiver: pc.addTransceiver(track, {
            direction: "sendonly",
            sendEncodings: [{ maxBitrate: track.kind === "video" ? 1_000_000 : 64_000 }],
          }),
        }));
        await pc.setLocalDescription(await pc.createOffer());
        const description = await gatherLocalDescription(pc, "offer");
        const tracks = transceivers.map(({ kind, transceiver }) => {
          if (transceiver.mid === null) throw new Error("Call track is missing a media identifier");
          return { trackName: kind, mid: transceiver.mid };
        });
        const result = await this.request({ action: "publish", description, tracks });
        this.announced = true;
        if (!result.description) throw new Error("Missing Cloudflare publication answer");
        await pc.setRemoteDescription(result.description);
        await waitForConnection(pc);
        this.send({ type: "SFU_READY" });
      } catch (err) {
        pc.close();
        if (this.announced && !this.closed) {
          await this.request({ action: "unpublish" }).catch(() => {});
          this.announced = false;
        }
        throw err;
      }
    });
  }

  updateCatalog(tracks: CallTrack[]) {
    const key = JSON.stringify(tracks.map(({ sessionId, trackName }) => [sessionId, trackName]));
    if (key === this.catalogKey) return;
    this.catalogKey = key;
    this.catalog = tracks;

    this.enqueue(async () => {
      if (tracks !== this.catalog) return;
      this.receivePeer?.close();
      this.onRemoteTracks([]);
      if (!tracks.length) return;

      const pc = callPeerConnection();
      this.receivePeer = pc;
      const byMid = new Map<string, CallTrack>();
      const received = new Map<string, RemoteCallTrack>();
      pc.addEventListener("track", ({ track, transceiver }) => {
        const publication = byMid.get(transceiver.mid ?? "");
        if (!publication || this.closed || pc !== this.receivePeer) return;
        received.set(transceiver.mid ?? "", { ...publication, stream: new MediaStream([track]) });
        this.onRemoteTracks([...received.values()]);
      });

      try {
        const result = await this.request({
          action: "subscribe", tracks: tracks.map(({ sessionId, trackName }) => ({ sessionId, trackName })),
        });
        if (!result.description || !result.tracks?.length) throw new Error("Missing Cloudflare subscription offer");
        result.tracks.forEach(({ mid, sessionId, trackName }, index) => {
          const publication = sessionId
            ? tracks.find((item) => item.sessionId === sessionId && item.trackName === trackName)
            : tracks[index];
          if (publication) byMid.set(mid, publication);
        });
        await pc.setRemoteDescription(result.description);
        await pc.setLocalDescription(await pc.createAnswer());
        await this.request({ action: "answer", description: await gatherLocalDescription(pc, "answer") });
      } catch (err) {
        pc.close();
        if (!this.closed) {
          this.onRemoteTracks([]);
          this.catalogKey = "";
        }
        throw err;
      }
    });
  }

  dispose() {
    this.closed = true;
    this.sendPeer?.close();
    this.receivePeer?.close();
    this.pending.forEach((finish) => finish(new Error("Left the room")));
  }

  private enqueue(action: () => Promise<void>) {
    this.queue = this.queue.then(async () => {
      if (!this.closed) await action();
    }).catch((err: unknown) => {
      if (!this.closed) this.onError(err instanceof Error ? err.message : "Call operation failed");
    });
  }

  private request(operation: SfuOperation): Promise<SfuResponse> {
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const finish = (result: SfuResponse | Error) => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        if (result instanceof Error) reject(result);
        else resolve(result);
      };
      const timer = window.setTimeout(() => finish(new Error("Call request timed out")), 16_000);
      this.pending.set(requestId, finish);
      try {
        this.send({ type: "SFU_REQUEST", requestId, operation });
      } catch {
        finish(new Error("Connect to a room first"));
      }
    });
  }

  private send(message: ClientToServerMessage) {
    if (this.closed || this.socket.readyState !== WebSocket.OPEN) throw new Error("The room connection closed");
    this.socket.send(JSON.stringify(message));
  }
}
