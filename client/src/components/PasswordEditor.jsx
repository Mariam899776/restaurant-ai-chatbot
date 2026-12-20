import { useState } from 'react';
import { request } from '../api.js';

/**
 * The owner changes their own password here. The current one is verified on the server
 * against the stored hash, so knowing the session token alone is not enough.
 */
export default function PasswordEditor({ notify }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (next !== repeat) {
      setError('The two new passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await request('/owner/change-password', {
        method: 'POST',
        auth: true,
        body: { current_password: current, new_password: next },
      });
      setCurrent('');
      setNext('');
      setRepeat('');
      notify('Password changed. Other devices are signed out.');
    } catch (err) {
      setError(
        err.code === 'wrong_password'
          ? 'That is not the current password.'
          : err.code === 'password_length'
            ? 'Use at least 8 characters.'
            : 'Could not change the password.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Password</h2>
          <p className="muted">
            Changing it signs out every other device. The current password is checked on the server.
          </p>
        </div>
      </div>
      <form onSubmit={handleSubmit} className="stack" style={{ maxWidth: 420 }}>
        <label className="field">
          <span>Current password</span>
          <input
            type="password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <label className="field">
          <span>New password</span>
          <input
            type="password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            autoComplete="new-password"
            minLength={8}
            maxLength={100}
            required
          />
        </label>
        <label className="field">
          <span>Repeat the new password</span>
          <input
            type="password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
            autoComplete="new-password"
            minLength={8}
            maxLength={100}
            required
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || next.length < 8}>
            {busy ? 'Saving...' : 'Change password'}
          </button>
        </div>
      </form>
    </section>
  );
}
