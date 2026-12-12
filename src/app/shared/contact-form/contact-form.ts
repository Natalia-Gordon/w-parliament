import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ContentService } from '../../core/content.service';
import { RecaptchaService } from '../../core/recaptcha.service';

type SendState = 'idle' | 'sending' | 'sent' | 'error';

interface ContactResponse {
  ok: boolean;
  error?: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  captcha: 'לא הצלחנו לאמת שההודעה נשלחה על ידי אדם. נא לרענן את הדף ולנסות שוב.',
  rate_limited: 'נשלחה הודעה מכתובת זו לפני זמן קצר. נא להמתין דקה ולנסות שוב.',
  invalid: 'אחד השדות אינו תקין. נא לבדוק את הפרטים ולנסות שוב.',
};
const DEFAULT_ERROR = 'אירעה שגיאה בשליחת ההודעה. נא לנסות שוב מאוחר יותר.';

/**
 * Replacement for the Contact Form 7 form. Submissions are POSTed to the endpoint configured at
 * build time (CONTACT_FORM_ENDPOINT) - a Google Apps Script web app (apps-script/contact-form)
 * that e-mails the recipients from the site's Gmail account. When RECAPTCHA_SITE_KEY is set, an
 * invisible reCAPTCHA Enterprise token is sent along and verified server-side.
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

  /** Emits `true` once the message was sent, so the page can swap its "we'd love to hear from you" intro. */
  readonly delivered = output<boolean>();

  protected readonly endpoint = computed(() => this.content.site()?.contactFormEndpoint ?? '');
  private readonly siteKey = computed(() => this.content.site()?.recaptchaSiteKey ?? '');
  protected readonly hasRecaptcha = computed(() => !!this.siteKey());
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

  protected invalid(control: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[control];
    return c.invalid && (c.touched || this.submitted());
  }

  /** Start loading reCAPTCHA as soon as the user interacts with the form. */
  protected preloadRecaptcha(): void {
    this.recaptcha.preload(this.siteKey());
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    if (this.form.invalid || this.state() === 'sending') {
      this.form.markAllAsTouched();
      return;
    }
    const { website, ...fields } = this.form.getRawValue();
    if (website) {
      this.state.set('sent');
      this.delivered.emit(true);
      return;
    }

    this.state.set('sending');
    try {
      const recaptchaToken = await this.recaptcha.execute(this.siteKey(), 'contact');
      // text/plain keeps this a "simple" CORS request (Apps Script web apps do not answer preflights)
      const response = await fetch(this.endpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...fields, recaptchaToken }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = (await response.json()) as ContactResponse;
      if (!result.ok) {
        this.errorMessage.set(ERROR_MESSAGES[result.error ?? ''] ?? DEFAULT_ERROR);
        this.state.set('error');
        return;
      }
      this.state.set('sent');
      this.delivered.emit(true);
      this.form.reset();
      this.submitted.set(false);
    } catch {
      this.errorMessage.set(DEFAULT_ERROR);
      this.state.set('error');
    }
  }
}
