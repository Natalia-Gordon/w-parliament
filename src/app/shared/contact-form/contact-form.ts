import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ContentService } from '../../core/content.service';
import { RecaptchaService } from '../../core/recaptcha.service';

type SendState = 'idle' | 'sending' | 'sent' | 'error';

interface ContactResponse {
  ok: boolean;
  error?: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  captcha: 'לא הצלחנו לאמת שההודעה נשלחה על ידי אדם. נא לסמן שוב את "אני לא רובוט" ולנסות שוב.',
  rate_limited: 'נשלחה הודעה מכתובת זו לפני זמן קצר. נא להמתין דקה ולנסות שוב.',
  invalid: 'אחד השדות אינו תקין. נא לבדוק את הפרטים ולנסות שוב.',
};
const DEFAULT_ERROR = 'אירעה שגיאה בשליחת ההודעה. נא לנסות שוב מאוחר יותר.';

/**
 * Replacement for the Contact Form 7 form. Submissions are POSTed to the endpoint configured at
 * build time (CONTACT_FORM_ENDPOINT) - a Google Apps Script web app (apps-script/contact-form)
 * that e-mails the recipients from the site's Gmail account. When RECAPTCHA_SITE_KEY is set, the
 * form shows a reCAPTCHA v2 checkbox and the token is verified server-side.
 */
@Component({
  selector: 'app-contact-form',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './contact-form.html',
  styleUrl: './contact-form.scss',
})
export class ContactForm {
  private readonly content = inject(ContentService);
  private readonly recaptcha = inject(RecaptchaService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly captchaHost = viewChild<ElementRef<HTMLElement>>('captcha');
  private captchaWidgetId: number | null = null;
  private renderedInto: HTMLElement | null = null;

  protected readonly endpoint = computed(() => this.content.site()?.contactFormEndpoint ?? '');
  private readonly siteKey = computed(() => this.content.site()?.recaptchaSiteKey ?? '');
  protected readonly hasRecaptcha = computed(() => !!this.siteKey());
  protected readonly captchaToken = signal('');
  protected readonly captchaFailed = signal(false);
  protected readonly state = signal<SendState>('idle');
  protected readonly errorMessage = signal(DEFAULT_ERROR);
  protected readonly submitted = signal(false);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(200)]],
    phone: ['', [Validators.maxLength(40), Validators.pattern(/^[\d\s+()-]*$/)]],
    subject: ['', [Validators.required, Validators.maxLength(200)]],
    message: ['', [Validators.maxLength(5000)]],
    // Honeypot: real users never see or fill this field
    website: [''],
  });

  constructor() {
    // Render the reCAPTCHA checkbox once its container exists in the DOM (browser only)
    effect(() => {
      const host = this.captchaHost()?.nativeElement;
      const siteKey = this.siteKey();
      if (!this.isBrowser || !host || !siteKey || host === this.renderedInto) return;
      this.renderedInto = host;
      this.recaptcha
        .render(host, siteKey, {
          onToken: (token) => {
            this.captchaToken.set(token);
            this.captchaFailed.set(false);
          },
          onReset: () => this.captchaToken.set(''),
        })
        .then((id) => (this.captchaWidgetId = id))
        .catch(() => {
          this.errorMessage.set('לא ניתן לטעון את אימות ה-reCAPTCHA. נא לרענן את הדף ולנסות שוב.');
          this.state.set('error');
        });
    });
  }

  protected invalid(control: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[control];
    return c.invalid && (c.touched || this.submitted());
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    if (this.form.invalid || this.state() === 'sending') {
      this.form.markAllAsTouched();
      return;
    }
    if (this.hasRecaptcha() && !this.captchaToken()) {
      this.captchaFailed.set(true);
      return;
    }
    const { website, ...fields } = this.form.getRawValue();
    if (website) {
      this.state.set('sent');
      return;
    }

    this.state.set('sending');
    try {
      // text/plain keeps this a "simple" CORS request (Apps Script web apps do not answer preflights)
      const response = await fetch(this.endpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...fields, recaptchaToken: this.captchaToken() }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = (await response.json()) as ContactResponse;
      if (!result.ok) {
        this.fail(ERROR_MESSAGES[result.error ?? ''] ?? DEFAULT_ERROR);
        return;
      }
      this.state.set('sent');
      this.form.reset();
      this.submitted.set(false);
    } catch {
      this.fail(DEFAULT_ERROR);
    }
  }

  private fail(message: string): void {
    this.errorMessage.set(message);
    this.state.set('error');
    // A reCAPTCHA token can only be verified once
    this.captchaToken.set('');
    if (this.captchaWidgetId !== null) this.recaptcha.reset(this.captchaWidgetId);
  }
}
