import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

interface RenderOptions {
  sitekey: string;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': () => void;
}

interface Grecaptcha {
  ready(callback: () => void): void;
  render(container: HTMLElement, options: RenderOptions): number;
  reset(widgetId?: number): void;
}

declare global {
  interface Window {
    grecaptcha?: Grecaptcha;
  }
}

export interface RecaptchaHandlers {
  onToken: (token: string) => void;
  onReset: () => void;
}

/** Lazily loads Google reCAPTCHA v2 ("I'm not a robot" checkbox) and renders the widget on demand. */
@Injectable({ providedIn: 'root' })
export class RecaptchaService {
  private readonly document = inject(DOCUMENT);
  private loading: Promise<Grecaptcha> | null = null;

  /** Renders the checkbox in `container` and returns the widget id. */
  async render(container: HTMLElement, siteKey: string, handlers: RecaptchaHandlers): Promise<number> {
    const grecaptcha = await this.load();
    await new Promise<void>((resolve) => grecaptcha.ready(resolve));
    return grecaptcha.render(container, {
      sitekey: siteKey,
      callback: (token) => handlers.onToken(token),
      'expired-callback': () => handlers.onReset(),
      'error-callback': () => handlers.onReset(),
    });
  }

  reset(widgetId: number): void {
    this.document.defaultView?.grecaptcha?.reset(widgetId);
  }

  private load(): Promise<Grecaptcha> {
    const win = this.document.defaultView;
    if (!win) return Promise.reject(new Error('No window'));
    if (win.grecaptcha?.render) return Promise.resolve(win.grecaptcha);
    this.loading ??= new Promise<Grecaptcha>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = 'https://www.google.com/recaptcha/api.js?render=explicit&hl=he';
      script.async = true;
      script.onload = () => (win.grecaptcha ? resolve(win.grecaptcha) : reject(new Error('reCAPTCHA missing')));
      script.onerror = () => {
        this.loading = null;
        reject(new Error('reCAPTCHA failed to load'));
      };
      this.document.head.appendChild(script);
    });
    return this.loading;
  }
}
