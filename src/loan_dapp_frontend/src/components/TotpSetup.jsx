import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { sha256Hex } from '../utils/hash';
import { randomBase32Secret, buildOtpauthUri, verifyTotp } from '../utils/totp';

// randomBase32Secret now imported from utils/totp

function generateBackupCodes(count = 8) {
    const codes = [];
    for (let i = 0; i < count; i++) {
        const bytes = new Uint8Array(6);
        crypto.getRandomValues(bytes);
        const code = Array.from(bytes)
            .map(b => (b % 10).toString())
            .join('')
            .slice(0, 8);
        codes.push(code);
    }
    return codes;
}

const issuer = 'Lendify';

function TotpSetup({ principal, onEnabled, onDisable, api }) {
    const [showSetup, setShowSetup] = useState(false);
    const [secret, setSecret] = useState('');
    const [uri, setUri] = useState('');
    const [qrDataUrl, setQrDataUrl] = useState('');
    const [firstCode, setFirstCode] = useState('');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [loadingSecret, setLoadingSecret] = useState(false);

    // Generate secret from backend when setup is shown
    useEffect(() => {
        if (showSetup && !secret) {
            setLoadingSecret(true);
            api.generateTotpSecret()
                .then(backendSecret => {
                    setSecret(backendSecret);
                    setLoadingSecret(false);
                })
                .catch(err => {
                    setError('Failed to generate secret: ' + err.message);
                    setLoadingSecret(false);
                });
        }
    }, [showSetup, secret, api]);

    useEffect(() => {
        if (secret) {
            try {
                const label = `${issuer}:${principal?.slice(0, 8)}`;
                const otpauth = buildOtpauthUri(secret, label, issuer);
                setUri(otpauth);
                QRCode.toDataURL(otpauth).then(setQrDataUrl).catch(err => {
                    setError('Failed to generate QR code: ' + err.message);
                });
            } catch (e) {
                setError('TOTP uri error: ' + e.message);
            }
        }
    }, [secret, principal]);

    const handleEnable = async () => {
        setBusy(true);
        setError(null);
        try {
            // Verify first code locally before saving
            const ok = await verifyTotp((firstCode || '').trim(), secret, 1);
            if (!ok) {
                setError('The code does not match this secret.');
                return;
            }
            const backupCodes = generateBackupCodes(8);
            const hashed = await Promise.all(backupCodes.map(c => sha256Hex(c)));
            const success = await api.enableTotp(secret, hashed, 1);
            if (!success) {
                setError('Failed to enable 2FA on server.');
                return;
            }
            // SECURITY FIX: Secret is now stored ONLY on backend
            // Client discards the secret after successful setup
            onEnabled && onEnabled({ backupCodes, secret: null });
        } catch (e) {
            // Surface common delegation / auth errors more clearly
            const msg = String(e?.message || e);
            if (/403|Failed to authenticate|Invalid delegation/i.test(msg)) {
                setError('Auth problem (403). Reload page, log in again, then retry enabling 2FA.');
            } else {
                setError(`Enable failed: ${msg}`);
            }
        } finally {
            setBusy(false);
        }
    };

    const handleNewSecret = async () => {
        setLoadingSecret(true);
        setSecret('');
        try {
            const newSecret = await api.generateTotpSecret();
            setSecret(newSecret);
        } catch (err) {
            setError('Failed to generate new secret: ' + err.message);
        } finally {
            setLoadingSecret(false);
        }
    };

    return (
        <div className="card">
            <h3>Two-Factor Authentication (TOTP)</h3>
            {!showSetup ? (
                <>
                    <p>Add an extra layer of security to your account by enabling two-factor authentication.</p>

                    {/* Security Info Box */}
                    <div style={{
                        background: 'rgba(96, 165, 250, 0.1)',
                        border: '2px solid #60a5fa',
                        borderRadius: '12px',
                        padding: '16px',
                        marginTop: '16px',
                        marginBottom: '16px'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                            <div style={{ fontSize: '1.5rem', flexShrink: 0 }}>🔐</div>
                            <div>
                                <h4 style={{ margin: '0 0 8px 0', color: '#60a5fa', fontSize: '1rem' }}>Why Enable 2FA?</h4>
                                <ul style={{ margin: 0, paddingLeft: '20px', color: '#cbd5e0', fontSize: '0.9rem', lineHeight: '1.6' }}>
                                    <li>Protects your account even if someone knows your password</li>
                                    <li>Required for critical operations like funding loans</li>
                                    <li>Industry-standard security (RFC 6238 TOTP)</li>
                                    <li>Works with Google Authenticator, Authy, and more</li>
                                </ul>
                            </div>
                        </div>
                    </div>

                    <button
                        className="button primary"
                        onClick={() => setShowSetup(true)}
                        style={{ marginTop: '12px' }}
                    >
                        Enable 2FA
                    </button>
                </>
            ) : (
                <>
                    {/* Critical Security Warnings */}
                    <div style={{
                        background: 'rgba(239, 68, 68, 0.1)',
                        border: '2px solid #ef4444',
                        borderRadius: '12px',
                        padding: '16px',
                        marginBottom: '20px'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                            <div style={{ fontSize: '1.5rem', flexShrink: 0 }}>⚠️</div>
                            <div>
                                <h4 style={{ margin: '0 0 8px 0', color: '#ef4444', fontSize: '1rem', fontWeight: '700' }}>
                                    CRITICAL SECURITY WARNINGS
                                </h4>
                                <ul style={{ margin: 0, paddingLeft: '20px', color: '#fca5a5', fontSize: '0.9rem', lineHeight: '1.7' }}>
                                    <li><strong>NEVER share your secret</strong> with anyone, including support staff</li>
                                    <li><strong>Save backup codes immediately</strong> - they're shown only once</li>
                                    <li><strong>Store backup codes securely</strong> offline (not in cloud storage)</li>
                                    <li><strong>Each backup code works once</strong> - mark used codes</li>
                                    <li><strong>Losing both</strong> authenticator + backup codes = permanent lockout</li>
                                </ul>
                            </div>
                        </div>
                    </div>

                    <p style={{ marginBottom: '16px', color: '#cbd5e0' }}>
                        Scan the QR code with an authenticator app (e.g., <strong>Google Authenticator</strong>, <strong>Authy</strong>, <strong>1Password</strong>).
                    </p>
                    {loadingSecret ? (
                        <div>Generating secure secret from backend...</div>
                    ) : qrDataUrl ? (
                        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                            <img src={qrDataUrl} alt="TOTP QR" style={{ width: 140, height: 140, border: '1px solid #eee', borderRadius: 8 }} />
                            <div style={{ flex: 1 }}>
                                <div className="small" style={{ wordBreak: 'break-all' }}>{uri}</div>
                                <div className="small" style={{ marginTop: 6 }}>
                                    Or enter secret manually: <code>{secret}</code>
                                </div>
                                <div style={{ marginTop: 8 }}>
                                    <label className="label">Enter code from app</label>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        value={firstCode}
                                        onChange={(e) => setFirstCode(e.target.value)}
                                        placeholder="xxxxxx"
                                        maxLength={6}
                                        className="input"
                                    />
                                </div>
                                {error && <div className="error-message">{error}</div>}
                                <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                                    <button className="button primary" onClick={handleEnable} disabled={busy}>Enable 2FA</button>
                                    <button className="button secondary" onClick={handleNewSecret} disabled={busy || loadingSecret}>New Secret</button>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div>Generating QR...</div>
                    )}
                    <div className="small" style={{ marginTop: 10, color: '#6b7280' }}>
                        Keep backup codes safe. You can use each code once if you lose access to your authenticator.
                    </div>
                </>
            )}
        </div>
    );
}

export default TotpSetup;
