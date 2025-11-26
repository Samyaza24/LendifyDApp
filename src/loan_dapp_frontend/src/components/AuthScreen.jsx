// components/AuthScreen.jsx
import React, { useState } from "react";
import { login } from "../services/actor";

function AuthScreen({ onLogin }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleLogin = async () => {
    setLoading(true);
    setError(null);
    
    try {
      const result = await login();
      if (result.authenticated) {
        onLogin(result);
      } else {
        setError("Authentication failed. Please try again.");
      }
    } catch (err) {
      console.error("Login error:", err);
      setError("Failed to authenticate. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-container">
        <div className="auth-header">
          <div className="logo-large" />
          <h1>DeFi Loan Platform</h1>
          <p className="auth-subtitle">Secure decentralized lending on Internet Computer</p>
        </div>

        <div className="auth-content">
          <div className="auth-card">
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
                  🔐 Sign in with Internet Identity
                </>
              )}
            </button>

            <div className="login-info">
              <p className="info-text">
                <strong>New to Internet Identity?</strong><br/>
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