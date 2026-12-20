import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Brand from '../components/Brand.jsx';
import { request, setToken } from '../api.js';

export default function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await request('/owner/login', {
        method: 'POST',
        body: { email, password },
      });
      setToken(result.token);
      navigate('/owner');
    } catch (err) {
      setError(
        err.code === 'wrong_email_or_password'
          ? 'That email and password do not match an account.'
          : 'Could not sign in. Is the server running?',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page page-centered">
      <div className="login-wrap">
        <Brand />
        <div className="card login-card">
          <h1>Owner sign in</h1>
          <p className="muted">Manage the menu, opening hours and questions customers ask.</p>

          <form onSubmit={handleSubmit} className="stack">
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@yourcafe.com"
                autoComplete="username"
                required
              />
            </label>

            <label className="field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Your password"
                autoComplete="current-password"
                required
              />
            </label>

            {error && <p className="form-error">{error}</p>}

            <button type="submit" className="btn btn-primary btn-wide" disabled={busy}>
              {busy ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        </div>

        <Link to="/" className="back-link">
          Back to the café page
        </Link>
      </div>
    </div>
  );
}
