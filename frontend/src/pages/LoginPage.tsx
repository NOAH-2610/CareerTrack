import { useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";

import { ApiError } from "../api/client";
import { useAuth } from "../auth/authContext";

interface LoginLocationState {
    from?: {
        pathname?: string;
    };
}

type LoginFieldErrors = {
    email: string | null;
    password: string | null;
};

export default function LoginPage() {
    const { login, isAuthenticated } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({
        email: null,
        password: null,
    });
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const emailInputRef = useRef<HTMLInputElement | null>(null);
    const passwordInputRef = useRef<HTMLInputElement | null>(null);
    const errorSummaryRef = useRef<HTMLParagraphElement | null>(null);

    const locationState = location.state as LoginLocationState | null;
    const requestedPath = locationState?.from?.pathname;

    const redirectPath =
        requestedPath &&
            requestedPath.startsWith("/") &&
            !requestedPath.startsWith("//") &&
            requestedPath !== "/login" &&
            requestedPath !== "/register"
            ? requestedPath
            : "/dashboard";

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setErrorMessage(null);

        const normalizedEmail = email.trim();
        const nextFieldErrors: LoginFieldErrors = {
            email: null,
            password: null,
        };

        if (!normalizedEmail) {
            nextFieldErrors.email = "Email is required.";
        } else if (emailInputRef.current?.validity.typeMismatch) {
            nextFieldErrors.email = "Enter a valid email address.";
        }

        if (!password) {
            nextFieldErrors.password = "Password is required.";
        }

        setFieldErrors(nextFieldErrors);

        if (nextFieldErrors.email) {
            emailInputRef.current?.focus();
            return;
        }

        if (nextFieldErrors.password) {
            passwordInputRef.current?.focus();
            return;
        }

        setIsSubmitting(true);

        try {
            await login({ email: normalizedEmail, password });

            navigate(redirectPath, { replace: true });
        } catch (error) {
            const nextMessage =
                error instanceof ApiError
                    ? error.message
                    : "Unable to log in. Please try again.";
            setErrorMessage(nextMessage);
            requestAnimationFrame(() => {
                errorSummaryRef.current?.focus();
            });
        } finally {
            setIsSubmitting(false);
        }
    }

    // Avoid showing the login form again when the user is already signed in.
    if (isAuthenticated) {
        return <Navigate to="/dashboard" replace />;
    }

    return (
        <main className="auth-page">
            <section className="auth-card" aria-labelledby="login-heading">
                <header className="auth-header">
                    <Link to="/login" className="brand">
                        CareerTrack
                    </Link>

                    <h1 id="login-heading">Welcome back</h1>

                    <p>
                        Sign in to continue managing your job applications.
                    </p>
                </header>

                <form className="auth-form" onSubmit={handleSubmit} noValidate>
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
                            aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
                        />
                        {fieldErrors.email && (
                            <p id="login-email-error" className="form-error" role="alert">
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
                            autoComplete="current-password"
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
                            placeholder="Enter your password"
                            disabled={isSubmitting}
                            aria-invalid={fieldErrors.password ? true : undefined}
                            aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
                        />
                        {fieldErrors.password && (
                            <p id="login-password-error" className="form-error" role="alert">
                                {fieldErrors.password}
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
                        {isSubmitting ? "Signing in..." : "Sign in"}
                    </button>
                </form>

                <p className="auth-footer">
                    Don't have an account?{" "}
                    <Link to="/register">Create one</Link>
                </p>
            </section>
        </main>
    );
}
