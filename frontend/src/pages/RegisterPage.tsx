import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { registerUser } from "../api/auth";
import { ApiError } from "../api/client";

type RegisterFieldErrors = {
    name: string | null;
    email: string | null;
    password: string | null;
    confirmPassword: string | null;
};

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_UTF8_BYTES = 72;

function getUtf8ByteLength(value: string): number {
    return new TextEncoder().encode(value).length;
}

export default function RegisterPage() {
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({
        name: null,
        email: null,
        password: null,
        confirmPassword: null,
    });
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const nameInputRef = useRef<HTMLInputElement | null>(null);
    const emailInputRef = useRef<HTMLInputElement | null>(null);
    const passwordInputRef = useRef<HTMLInputElement | null>(null);
    const confirmPasswordInputRef = useRef<HTMLInputElement | null>(null);
    const errorSummaryRef = useRef<HTMLParagraphElement | null>(null);

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (isSubmitting) {
            return;
        }

        setErrorMessage(null);
        setSuccessMessage(null);

        const normalizedName = name.trim();
        const normalizedEmail = email.trim();
        const nextFieldErrors: RegisterFieldErrors = {
            name: null,
            email: null,
            password: null,
            confirmPassword: null,
        };

        if (!normalizedName) {
            nextFieldErrors.name = "Full name is required.";
        }

        if (!normalizedEmail) {
            nextFieldErrors.email = "Email is required.";
        } else if (emailInputRef.current?.validity.typeMismatch) {
            nextFieldErrors.email = "Enter a valid email address.";
        }

        if (!password) {
            nextFieldErrors.password = "Password is required.";
        } else if (password.length < PASSWORD_MIN_LENGTH) {
            nextFieldErrors.password = "Password must be at least 8 characters long.";
        } else if (getUtf8ByteLength(password) > PASSWORD_MAX_UTF8_BYTES) {
            nextFieldErrors.password = "Password must not exceed 72 UTF-8 bytes.";
        }

        if (!confirmPassword) {
            nextFieldErrors.confirmPassword = "Please confirm your password.";
        } else if (password !== confirmPassword) {
            nextFieldErrors.confirmPassword = "Passwords do not match.";
        }

        setFieldErrors(nextFieldErrors);

        if (nextFieldErrors.name) {
            nameInputRef.current?.focus();
            return;
        }
        if (nextFieldErrors.email) {
            emailInputRef.current?.focus();
            return;
        }
        if (nextFieldErrors.password) {
            passwordInputRef.current?.focus();
            return;
        }
        if (nextFieldErrors.confirmPassword) {
            confirmPasswordInputRef.current?.focus();
            return;
        }

        setIsSubmitting(true);

        try {
            const response = await registerUser({
                name: normalizedName,
                email: normalizedEmail,
                password,
            });

            setSuccessMessage(
                response.message || "Your account was created successfully.",
            );
            setName("");
            setEmail("");
            setPassword("");
            setConfirmPassword("");
            setFieldErrors({
                name: null,
                email: null,
                password: null,
                confirmPassword: null,
            });
        } catch (error) {
            const nextMessage =
                error instanceof ApiError
                    ? error.message
                    : "Something went wrong. Please try again.";
            setErrorMessage(nextMessage);
            requestAnimationFrame(() => {
                errorSummaryRef.current?.focus();
            });
        } finally {
            setIsSubmitting(false);
        }
    }

    const passwordDescribedBy = [
        "register-password-requirements",
        fieldErrors.password ? "register-password-error" : null,
    ]
        .filter(Boolean)
        .join(" ");

    return (
        <main className="auth-page">
            <section className="auth-card" aria-labelledby="register-heading">
                <header className="auth-header">
                    <Link to="/login" className="brand">
                        CareerTrack
                    </Link>

                    <h1 id="register-heading">Create your account</h1>

                    <p>
                        Start organizing your job applications in one place.
                    </p>
                </header>

                {successMessage ? (
                    <div className="registration-success" role="status">
                        <h2>Registration successful!</h2>
                        <p>{successMessage}</p>

                        <Link
                            to="/login"
                            className="auth-submit registration-login-link"
                        >
                            Continue to sign in
                        </Link>
                    </div>
                ) : (
                    <form className="auth-form" onSubmit={handleSubmit} noValidate>
                        <div className="form-field">
                            <label htmlFor="name">Full name</label>
                            <input
                                ref={nameInputRef}
                                id="name"
                                name="name"
                                type="text"
                                autoComplete="name"
                                value={name}
                                onChange={(event) => {
                                    setName(event.target.value);
                                    if (fieldErrors.name) {
                                        setFieldErrors((current) => ({ ...current, name: null }));
                                    }
                                    if (errorMessage) {
                                        setErrorMessage(null);
                                    }
                                }}
                                placeholder="Enter your full name"
                                disabled={isSubmitting}
                                aria-invalid={fieldErrors.name ? true : undefined}
                                aria-describedby={fieldErrors.name ? "register-name-error" : undefined}
                            />
                            {fieldErrors.name && (
                                <p id="register-name-error" className="form-error" role="alert">
                                    {fieldErrors.name}
                                </p>
                            )}
                        </div>

                        <div className="form-field">
                            <label htmlFor="email">Email address</label>
                            <input
                                ref={emailInputRef}
                                id="email"
                                name="email"
                                type="email"
                                autoComplete="email"
                                value={email}
                                onChange={(event) => {
                                    setEmail(event.target.value);
                                    if (fieldErrors.email) {
                                        setFieldErrors((current) => ({ ...current, email: null }));
                                    }
                                    if (errorMessage) {
                                        setErrorMessage(null);
                                    }
                                }}
                                placeholder="you@example.com"
                                disabled={isSubmitting}
                                aria-invalid={fieldErrors.email ? true : undefined}
                                aria-describedby={fieldErrors.email ? "register-email-error" : undefined}
                            />
                            {fieldErrors.email && (
                                <p id="register-email-error" className="form-error" role="alert">
                                    {fieldErrors.email}
                                </p>
                            )}
                        </div>

                        <div className="form-field">
                            <label htmlFor="password">Password</label>
                            <input
                                ref={passwordInputRef}
                                id="password"
                                name="password"
                                type="password"
                                autoComplete="new-password"
                                value={password}
                                onChange={(event) => {
                                    setPassword(event.target.value);
                                    if (fieldErrors.password) {
                                        setFieldErrors((current) => ({ ...current, password: null }));
                                    }
                                    if (errorMessage) {
                                        setErrorMessage(null);
                                    }
                                }}
                                placeholder="At least 8 characters"
                                disabled={isSubmitting}
                                aria-invalid={fieldErrors.password ? true : undefined}
                                aria-describedby={passwordDescribedBy}
                            />
                            <p id="register-password-requirements" className="form-helper-text">
                                Must be at least 8 characters and no more than 72 UTF-8 bytes.
                            </p>
                            {fieldErrors.password && (
                                <p id="register-password-error" className="form-error" role="alert">
                                    {fieldErrors.password}
                                </p>
                            )}
                        </div>

                        <div className="form-field">
                            <label htmlFor="confirmPassword">
                                Confirm password
                            </label>
                            <input
                                ref={confirmPasswordInputRef}
                                id="confirmPassword"
                                name="confirmPassword"
                                type="password"
                                autoComplete="new-password"
                                value={confirmPassword}
                                onChange={(event) => {
                                    setConfirmPassword(event.target.value);
                                    if (fieldErrors.confirmPassword) {
                                        setFieldErrors((current) => ({ ...current, confirmPassword: null }));
                                    }
                                    if (errorMessage) {
                                        setErrorMessage(null);
                                    }
                                }}
                                placeholder="Re-enter your password"
                                disabled={isSubmitting}
                                aria-invalid={fieldErrors.confirmPassword ? true : undefined}
                                aria-describedby={fieldErrors.confirmPassword ? "register-confirm-password-error" : undefined}
                            />
                            {fieldErrors.confirmPassword && (
                                <p id="register-confirm-password-error" className="form-error" role="alert">
                                    {fieldErrors.confirmPassword}
                                </p>
                            )}
                        </div>

                        {errorMessage && (
                            <p
                                ref={errorSummaryRef}
                                className="form-error"
                                role="alert"
                                tabIndex={-1}
                            >
                                {errorMessage}
                            </p>
                        )}

                        <button type="submit" className="auth-submit" disabled={isSubmitting}>
                            {isSubmitting ? "Creating account..." : "Create account"}
                        </button>
                    </form>
                )}

                <p className="auth-footer">
                    Already have an account?{" "}
                    <Link to="/login">Sign in</Link>
                </p>
            </section>
        </main>
    );
}
