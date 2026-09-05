export type RealtimeEvent = { type: string; payload: unknown }

export class WsClient {
  private socket: WebSocket | null = null
  private retries = 0

  constructor(
    private readonly url: string,
    private readonly onEvent: (event: RealtimeEvent) => void,
  ) {}

  connect() {
    this.socket = new WebSocket(this.url)
    this.socket.onmessage = (message) =>
      this.onEvent(JSON.parse(message.data as string) as RealtimeEvent)
    this.socket.onclose = () => {
      if (this.retries < 5) {
        this.retries += 1
        window.setTimeout(() => this.connect(), 1000 * this.retries)
      }
    }
  }

  close() {
    this.socket?.close()
    this.socket = null
  }
}
