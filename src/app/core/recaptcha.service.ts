import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

interface Grecaptcha {
  ready(callback: () => void): void;
  execute(siteKey: string, options: { action: string }): Promise<string>;
}

declare global {
  interface Window {
    grecaptcha?: Grecaptcha;
  }
}

/** Lazily loads Google reCAPTCHA v3 (only when the contact form is used) and issues tokens. */
@Injectable({ providedIn: 'root' })
export class RecaptchaService {
  private readonly document = inject(DOCUMENT);
  private loading: Promise<Grecaptcha> | null = null;

  /** Starts loading the script (e.g. when the user focuses the form). Safe to call repeatedly. */
  preload(siteKey: string): void {
    if (siteKey) this.load(siteKey).catch(() => undefined);
  }

  /** Returns a token for `action`, or an empty string when reCAPTCHA is not configured. */
  async execute(siteKey: string, action: string): Promise<string> {
    if (!siteKey) return '';
    const grecaptcha = await this.load(siteKey);
    await new Promise<void>((resolve) => grecaptcha.ready(resolve));
    return grecaptcha.execute(siteKey, { action });
  }

  private load(siteKey: string): Promise<Grecaptcha> {
    const win = this.document.defaultView;
    if (!win) return Promise.reject(new Error('No window'));
    if (win.grecaptcha) return Promise.resolve(win.grecaptcha);
    this.loading ??= new Promise<Grecaptcha>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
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
