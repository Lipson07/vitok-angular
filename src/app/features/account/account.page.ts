import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api';

const EMAIL_KEY = 'vitok-angular:auth-email';

function rememberedEmail(): string {
  try {
    return sessionStorage.getItem(EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberEmail(email: string): void {
  try {
    if (email) sessionStorage.setItem(EMAIL_KEY, email);
    else sessionStorage.removeItem(EMAIL_KEY);
  } catch {
    // The form remains usable when session storage is disabled.
  }
}

@Component({
  selector: 'vitok-account-page',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './account.page.html',
  styleUrl: './account.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly api = inject(ApiService);
  private readonly routeData = toSignal(this.route.data, { initialValue: this.route.snapshot.data });
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  protected readonly registration = computed(() => this.routeData()['mode'] === 'register');
  protected readonly showPassword = signal(false);
  protected readonly submitted = signal(false);
  protected readonly busy = signal(false);
  protected readonly failure = signal('');
  protected readonly returnPath = computed(() => {
    const candidate = this.query().get('return') || '/';
    return /^\/(?!\/)[^\\\u0000-\u0020]*$/.test(candidate) ? candidate : '/';
  });
  protected readonly returnUrl = computed(() => this.router.parseUrl(this.returnPath()));
  protected readonly form = inject(NonNullableFormBuilder).group({
    email: [
      rememberedEmail(),
      [
        Validators.required,
        Validators.maxLength(254),
        Validators.pattern(/^\s*[^\s@]+@[^\s@]+\.[^\s@]+\s*$/),
      ],
    ],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
  });

  constructor() {
    this.form.controls.email.valueChanges.pipe(takeUntilDestroyed()).subscribe(rememberEmail);
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.failure.set(''));
  }

  protected async submit(emailInput: HTMLInputElement, passwordInput: HTMLInputElement): Promise<void> {
    if (this.busy()) return;

    this.submitted.set(true);
    this.failure.set('');
    if (this.form.invalid) {
      (this.form.controls.email.invalid ? emailInput : passwordInput).focus();
      return;
    }

    const { email, password } = this.form.getRawValue();
    this.busy.set(true);
    try {
      await this.api.authenticate(this.registration() ? 'register' : 'login', email.trim(), password);
      rememberEmail('');
      if (!this.destroyRef.destroyed) await this.router.navigateByUrl(this.returnUrl());
    } catch (error) {
      this.failure.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async signOut(): Promise<void> {
    if (this.busy()) return;

    this.busy.set(true);
    this.failure.set('');
    try {
      await this.api.logout();
      if (!this.destroyRef.destroyed) await this.router.navigateByUrl('/');
    } catch (error) {
      this.failure.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
