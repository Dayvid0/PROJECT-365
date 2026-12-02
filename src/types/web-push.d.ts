declare module "web-push" {
  export interface WebPushKeys {
    p256dh: string;
    auth: string;
  }

  export interface WebPushSubscription {
    endpoint: string;
    keys?: WebPushKeys;
  }

  export type WebPushPayload = string | { [key: string]: unknown };

  export interface WebPushSendOptions {
    TTL?: number;
    urgency?: "very-low" | "low" | "normal" | "high";
    topic?: string;
    headers?: Record<string, string>;
  }

  export function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  export function sendNotification(
    subscription: WebPushSubscription,
    payload?: WebPushPayload,
    options?: WebPushSendOptions
  ): Promise<void>;
  export function getVapidHeaders(
    subject: string,
    publicKey: string,
    privateKey: string
  ): Promise<Record<string, string>>;
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
