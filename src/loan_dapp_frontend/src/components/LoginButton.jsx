// components/LoginButton.jsx
import React from "react";
import { AuthClient } from "@dfinity/auth-client";

export default function LoginButton({ onLogin }) {
  const handleLogin = async () => {
    const authClient = await AuthClient.create();
    await authClient.login({
      identityProvider: "https://identity.ic0.app/#authorize",
      onSuccess: async () => {
        onLogin && onLogin();
        window.location.reload();
      }
    });
  };

  return <button className="button" onClick={handleLogin}>Sign in with Internet Identity</button>;
}
