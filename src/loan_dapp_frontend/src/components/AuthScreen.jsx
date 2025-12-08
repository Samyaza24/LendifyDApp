// components/AuthScreen.jsx
import React, { useState, useEffect } from "react";
import { login, getActor } from "../services/actor";
import { userService } from "../services/userService";
import { verifyTotp } from "../utils/totp";
import { sha256Hex } from "../utils/hash";

function AuthScreen({ onLogin }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showTotp, setShowTotp] = useState(false);
  const [pendingResult, setPendingResult] = useState(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpMode, setTotpMode] = useState('totp'); // 'totp' | 'backup'
  const [verifyingTotp, setVerifyingTotp] = useState(false);

  const handleLogin = async () => {
    setLoading(true);
    setError(null);

    try {
      const result = await login();
      if (result.authenticated) {
        // Check if TOTP is enabled for this account
        const enabled = await userService.isTotpEnabled();
        if (enabled) {
          setPendingResult(result);
          setShowTotp(true);
          setLoading(false);
        } else {
          onLogin(result);
        }
      } else {
        setError("Authentication failed. Please try again.");
        setLoading(false);
      }
    } catch (err) {
      console.error("Login error:", err);
      setError("Failed to authenticate. Please try again.");
      setLoading(false);
    }
  };

  const handleTotpVerify = async () => {
    setVerifyingTotp(true);
    setError(null);
    try {
      if (totpMode === 'totp') {
        // Fetch secret from backend for verification (session only)
        const secret = await userService.getTotpSecretForVerification();
        if (!secret) {
          setError('TOTP not set up. Use a backup code.');
          setVerifyingTotp(false);
          return;
        }
        const ok = await verifyTotp(totpCode.trim(), secret, 1);
        if (ok) {
          setShowTotp(false);
          if (pendingResult) {
            onLogin(pendingResult);
            setPendingResult(null);
          }
        } else {
          setError('Invalid code. Please try again.');
        }
      } else {
        const hash = await sha256Hex(totpCode.trim());
        const ok = await userService.consumeTotpBackup(hash);
        if (ok) {
          setShowTotp(false);
          if (pendingResult) {
            onLogin(pendingResult);
            setPendingResult(null);
          }
        } else {
          setError('Backup code not valid or already used.');
        }
      }
    } catch (e) {
      console.error('TOTP verify error:', e);
      setError('Verification failed.');
    } finally {
      setVerifyingTotp(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-container">
        <div className="auth-header">
          <div className="logo-large" />
          <h1>Lendify</h1>
          <p className="auth-subtitle">Secure decentralized lending on Internet Computer</p>
        </div>

        <div className="auth-content">
          <div className="auth-card">
            {!showTotp ? (
              <>
                <h2>Sign In</h2>
                <p className="auth-description">
                  Connect with Internet Identity to access secure, decentralized lending.
                </p>

                {error && (
                  <div className="error-message">
                    {error}
                  </div>
                )}

                <button
                  className="login-button"
                  onClick={handleLogin}
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <span className="spinner"></span>
                      Connecting...
                    </>
                  ) : (
                    <>
                      Sign in with Internet Identity
                    </>
                  )}
                </button>

                <div className="login-info">
                  <p className="info-text">
                    <strong>New to Internet Identity?</strong><br />
                    Don't worry! You'll be guided through creating a secure digital identity.
                  </p>

                  <div className="security-info">
                    <h3>🔒 Secure & Private</h3>
                    <ul>
                      <li>No passwords to remember</li>
                      <li>Cryptographic authentication</li>
                      <li>Your identity stays on your device</li>
                      <li>No tracking or data collection</li>
                    </ul>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h2>🔐 Two-Factor Authentication</h2>
                <p className="auth-description">
                  {totpMode === 'totp'
                    ? 'Enter the 6-digit code from your authenticator app.'
                    : 'Enter one of your backup codes.'}
                </p>

                {error && (
                  <div className="error-message">
                    {error}
                  </div>
                )}

                <div style={{ marginBottom: '20px' }}>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={totpCode}
                    onChange={(e) => {
                      const val = totpMode === 'totp' ? e.target.value.replace(/\D/g, '') : e.target.value;
                      if (totpMode === 'totp' && val.length <= 6) {
                        setTotpCode(val);
                      } else if (totpMode === 'backup') {
                        setTotpCode(val);
                      }
                      setError(null);
                    }}
                    placeholder={totpMode === 'totp' ? 'XXXXXX' : 'Backup code'}
                    maxLength={totpMode === 'totp' ? 6 : 16}
                    autoFocus
                    style={{
                      width: '100%',
                      padding: '16px',
                      borderRadius: '12px',
                      border: error ? '2px solid #f87171' : '2px solid #4a5568',
                      background: '#2d3748',
                      color: 'white',
                      fontSize: '1.2rem',
                      textAlign: 'center',
                      letterSpacing: totpMode === 'totp' ? '0.5em' : 'normal',
                      outline: 'none'
                    }}
                  />
                </div>

                <button
                  className="login-button"
                  onClick={handleTotpVerify}
                  disabled={verifyingTotp || (totpMode === 'totp' && totpCode.length !== 6)}
                  style={{ marginBottom: '16px' }}
                >
                  {verifyingTotp ? (
                    <>
                      <span className="spinner"></span>
                      Verifying...
                    </>
                  ) : (
                    'Continue'
                  )}
                </button>

                <div style={{ textAlign: 'center', marginTop: '16px' }}>
                  {totpMode === 'totp' ? (
                    <button
                      onClick={() => {
                        setTotpMode('backup');
                        setTotpCode('');
                        setError(null);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#6ee7b7',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                        fontSize: '0.9rem'
                      }}
                    >
                      Use a backup code
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setTotpMode('totp');
                        setTotpCode('');
                        setError(null);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#6ee7b7',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                        fontSize: '0.9rem'
                      }}
                    >
                      Use authenticator code
                    </button>
                  )}
                </div>

                <div style={{ textAlign: 'center', marginTop: '12px' }}>
                  <button
                    onClick={() => {
                      setShowTotp(false);
                      setPendingResult(null);
                      setTotpCode('');
                      setError(null);
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#a0aec0',
                      cursor: 'pointer',
                      fontSize: '0.9rem'
                    }}
                  >
                    ← Back to login
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="auth-footer">
          <p>Powered by Internet Computer blockchain technology</p>
        </div>
      </div>
    </div>
  );
}


export default AuthScreen;