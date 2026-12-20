import { useState } from "react";
import { apiRequest, TOKEN_KEY } from "../services/api";
import "./AuthScreen.css";

export default function AuthScreen({ onAuthenticated, connectionError }) {
	const [mode, setMode] = useState("login");
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	async function submit(event) {
		event.preventDefault();
		setError("");
		setBusy(true);
		try {
			const result = await apiRequest(`/auth/${mode === "login" ? "login" : "register"}`, {
				method: "POST",
				body: JSON.stringify(mode === "login" ? { email, password } : { name, email, password }),
			});
			localStorage.setItem(TOKEN_KEY, result.token);
			onAuthenticated(result.user);
		} catch (requestError) {
			setError(requestError.message);
		} finally {
			setBusy(false);
		}
	}

	function changeMode(nextMode) {
		setMode(nextMode);
		setError("");
	}

	return (
		<main className="auth-page">
			<div className="auth-orbit orbit-one" />
			<div className="auth-orbit orbit-two" />
			<a className="auth-brand" href="#home">
				<span className="brand-mark">
					<i />
					<i />
					<i />
					<i />
				</span>
				<span>
					folio<span className="brand-dot">.</span>
				</span>
			</a>
			<section className="auth-card">
				<div className="auth-kicker">
					<span /> PRIVATE FILE WORKSPACE
				</div>
				<h1>{mode === "login" ? "Welcome back" : "Create your workspace"}</h1>
				<p className="auth-intro">
					{mode === "login" ? "Sign in to pick up right where you left off." : "Your files, organized and ready to go."}
				</p>
				{connectionError && (
					<div className="auth-error" role="alert">
						{connectionError}
					</div>
				)}
				<form onSubmit={submit}>
					{mode === "register" && (
						<label className="auth-field">
							<span>Your name</span>
							<input
								autoComplete="name"
								required
								minLength={2}
								maxLength={80}
								value={name}
								onChange={(event) => setName(event.target.value)}
								placeholder="Jordan Davis"
							/>
						</label>
					)}
					<label className="auth-field">
						<span>Email address</span>
						<input
							type="email"
							autoComplete="email"
							required
							maxLength={254}
							value={email}
							onChange={(event) => setEmail(event.target.value)}
							placeholder="you@example.com"
						/>
					</label>
					<label className="auth-field">
						<span>Password</span>
						<input
							type="password"
							autoComplete={mode === "login" ? "current-password" : "new-password"}
							required
							minLength={mode === "register" ? 12 : 1}
							maxLength={72}
							value={password}
							onChange={(event) => setPassword(event.target.value)}
							placeholder={mode === "register" ? "12 characters minimum" : "Your password"}
						/>
					</label>
					{error && (
						<div className="auth-error" role="alert">
							{error}
						</div>
					)}
					<button className="auth-submit" type="submit" disabled={busy}>
						{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"} <span>→</span>
					</button>
				</form>
				<div className="auth-switch">
					{mode === "login" ? "New to Folio?" : "Already have an account?"}{" "}
					<button type="button" onClick={() => changeMode(mode === "login" ? "register" : "login")}>
						{mode === "login" ? "Create an account" : "Sign in"}
					</button>
				</div>
				<div className="auth-note">
					<span>⌑</span> Your files are private to your account.
				</div>
			</section>
			<div className="auth-foot">
				A calmer place for all your work <i>✦</i>
			</div>
		</main>
	);
}
