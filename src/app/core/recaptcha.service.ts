import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

interface GrecaptchaEnterprise {
  ready(callback: () => void): void;
  execute(siteKey: string, options: { action: string }): Promise<string>;
}

declare global {
  interface Window {
    grecaptcha?: { enterprise?: GrecaptchaEnterprise };
  }
}

/**
 * Lazily loads Google reCAPTCHA Enterprise (score based, invisible) when the contact form is used
 * and issues tokens that the Apps Script backend verifies through the reCAPTCHA Enterprise API.
 */
@Injectable({ providedIn: 'root' })
export class RecaptchaService {
  private readonly document = inject(DOCUMENT);
  private loading: Promise<GrecaptchaEnterprise> | null = null;

  /** Starts loading the script (e.g. when the user focuses the form). Safe to call repeatedly. */
  preload(siteKey: string): void {
    if (siteKey) this.load(siteKey).catch(() => undefined);
  }

  /** Returns a token for `action`, or an empty string when reCAPTCHA is not configured. */
  async execute(siteKey: string, action: string): Promise<string> {
    if (!siteKey) return '';
    const enterprise = await this.load(siteKey);
    await new Promise<void>((resolve) => enterprise.ready(resolve));
    return enterprise.execute(siteKey, { action });
  }

  private load(siteKey: string): Promise<GrecaptchaEnterprise> {
    const win = this.document.defaultView;
    if (!win) return Promise.reject(new Error('No window'));
    if (win.grecaptcha?.enterprise) return Promise.resolve(win.grecaptcha.enterprise);
    this.loading ??= new Promise<GrecaptchaEnterprise>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = `https://www.google.com/recaptcha/enterprise.js?render=${encodeURIComponent(siteKey)}`;
      script.async = true;
      script.onload = () =>
        win.grecaptcha?.enterprise ? resolve(win.grecaptcha.enterprise) : reject(new Error('reCAPTCHA missing'));
      script.onerror = () => {
        this.loading = null;
        reject(new Error('reCAPTCHA failed to load'));
      };
      this.document.head.appendChild(script);
    });
    return this.loading;
  }
}
