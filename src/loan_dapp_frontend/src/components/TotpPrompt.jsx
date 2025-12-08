import React, { useState } from 'react';
import { sha256Hex } from '../utils/hash';
import { userService } from '../services/userService';
import { verifyTotp } from '../utils/totp';

function TotpPrompt({ onVerified, onCancel }) {
    const [code, setCode] = useState('');
    const [error, setError] = useState(null);
    const [mode, setMode] = useState('totp'); // 'totp' | 'backup'

    const handleVerify = async () => {
        try {
            if (mode === 'totp') {
                // Fetch secret from backend for verification (session only)
                const secret = await userService.getTotpSecretForVerification();
                if (!secret) {
                    setError('TOTP not set up. Use a backup code below.');
                    return;
                }
                const ok = await verifyTotp(code.trim(), secret, 1);
                if (ok) {
                    setError(null);
                    onVerified && onVerified();
                } else {
                    setError('Invalid code. Please try again.');
                }
            } else {
                const hash = await sha256Hex(code.trim());
                const ok = await userService.consumeTotpBackup(hash);
                if (ok) {
                    setError(null);
                    onVerified && onVerified();
                } else {
                    setError('Backup code not valid or already used.');
                }
            }
        } catch (e) {
            console.error('TOTP verify error:', e);
            setError('Verification failed.');
        }
    };

    return (
        <div className="modal-backdrop">
            <div className="modal">
                <h3>Two-Factor Authentication</h3>
                {mode === 'totp' ? (
                    <p>Enter the 6-digit code from your authenticator app.</p>
                ) : (
                    <p>Enter one of your backup codes. Each code can be used once.</p>
                )}
                <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={mode === 'totp' ? '123456' : 'Backup code'}
                    maxLength={mode === 'totp' ? 6 : 16}
                    className="input"
                    autoFocus
                />
                {error && <div className="error-message">{error}</div>}
                <div className="small" style={{ marginTop: 8 }}>
                    {mode === 'totp' ? (
                        <button className="link" onClick={() => { setMode('backup'); setCode(''); setError(null); }}>Use a backup code</button>
                    ) : (
                        <button className="link" onClick={() => { setMode('totp'); setCode(''); setError(null); }}>Use authenticator code</button>
                    )}
                </div>
                <div className="modal-actions">
                    <button className="button primary" onClick={handleVerify}>Verify</button>
                    <button className="button secondary" onClick={onCancel}>Cancel</button>
                </div>
            </div>
        </div>
    );
}

export default TotpPrompt;
