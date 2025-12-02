// components/Profile.jsx
import React, { useEffect, useState } from "react";
import { getActor, getPrincipal } from "../services/actor";
import Toast from "./Toast";
import { formatNumberWithCommas, removeCommas } from "../utils/formatters";

export default function Profile({ refreshFlag }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [toast, setToast] = useState(null);

  // Form fields
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [employmentStatus, setEmploymentStatus] = useState("");
  const [monthlyIncome, setMonthlyIncome] = useState("");
  const [displayMonthlyIncome, setDisplayMonthlyIncome] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [identityVerified, setIdentityVerified] = useState(false);
  const [isNameLocked, setIsNameLocked] = useState(false);

  const loadProfile = async () => {
    setLoading(true);
    try {
      const actor = getActor();
      const principal = getPrincipal();
      const { Principal } = await import("@dfinity/principal");
      const principalObj = Principal.fromText(principal);
      const result = await actor.getAccount(principalObj);

      if (result && result.length > 0) {
        const prof = result[0];
        setProfile(prof);

        // Populate form fields - handle optional fields correctly (they come as [value] arrays from Motoko optionals)
        // All optional fields need to be checked if they're arrays
        const fullNameVal = (prof.fullName && Array.isArray(prof.fullName) && prof.fullName.length > 0) ? prof.fullName[0] : (prof.fullName || "");
        const phoneVal = (prof.phoneNumber && prof.phoneNumber.length > 0) ? prof.phoneNumber[0] : "";
        const employmentVal = (prof.employmentStatus && prof.employmentStatus.length > 0) ? prof.employmentStatus[0] : "";
        const incomeVal = (prof.monthlyIncome && prof.monthlyIncome.length > 0) ? prof.monthlyIncome[0] : 0;
        const bankVal = (prof.bankAccount && prof.bankAccount.length > 0) ? prof.bankAccount[0] : "";

        setFullName(fullNameVal || "");
        setIsNameLocked(!!(fullNameVal && String(fullNameVal).trim().length > 0));
        setPhoneNumber(phoneVal || "");
        setEmploymentStatus(employmentVal || "");
        const incomeNumberStr = incomeVal ? (Number(incomeVal) / 100).toString() : "";
        setMonthlyIncome(incomeNumberStr);
        setDisplayMonthlyIncome(incomeNumberStr ? formatNumberWithCommas(incomeNumberStr) : "");
        setBankAccount(bankVal || "");
        setIdentityVerified(prof.identityVerified || false);

        console.log("Profile loaded:", { fullName: fullNameVal, phone: phoneVal, employment: employmentVal, income: incomeVal, bank: bankVal });
      }
    } catch (err) {
      console.error("Error loading profile:", err);
      setToast({ message: "Failed to load profile", type: "error" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, [refreshFlag]); // Reload profile when refreshFlag changes

  const handleSave = async () => {
    // Validation - handle fullName whether it's string or array
    const nameValue = typeof fullName === 'string' ? fullName : (Array.isArray(fullName) && fullName.length > 0 ? fullName[0] : "");
    if (!isNameLocked && (!nameValue || !nameValue.trim())) {
      setToast({ message: "Full name is required", type: "error" });
      return;
    }

    if (phoneNumber && phoneNumber.length !== 11) {
      setToast({ message: "Phone number must be 11 digits", type: "error" });
      return;
    }

    try {
      const actor = getActor();
      const monthlyIncomeInCents = monthlyIncome ? Math.round(parseFloat(removeCommas(monthlyIncome)) * 100) : 0;

      // Extract string value from fullName (could be string or array)
      const nameValue = typeof fullName === 'string' ? fullName : (Array.isArray(fullName) && fullName.length > 0 ? fullName[0] : "");

      console.log("Saving profile with values:", {
        fullName: nameValue,
        phoneNumber: phoneNumber || "",
        employmentStatus: employmentStatus || "",
        monthlyIncome: monthlyIncomeInCents,
        bankAccount: bankAccount || "",
        identityVerified
      });

      const maskedBank = bankAccount && bankAccount.trim().length > 0
        ? `****${bankAccount.trim().slice(-4)}`
        : "";

      await actor.updateBorrowerProfile(
        nameValue,
        phoneNumber || "",
        employmentStatus || "",
        BigInt(monthlyIncomeInCents),
        maskedBank,
        identityVerified
      );

      console.log("Profile save successful!");
      setToast({ message: "Profile updated successfully!", type: "success" });
      // Lock the name after first successful save, if it wasn't already locked
      if (!isNameLocked && nameValue && nameValue.trim()) {
        setIsNameLocked(true);
      }
      setIsEditing(false);
      await loadProfile();
    } catch (err) {
      console.error("Error saving profile:", err);
      setToast({ message: "Failed to update profile: " + String(err), type: "error" });
    }
  };

  const formatCurrency = (amountInCents) => {
    const amount = Number(amountInCents) / 100;
    return `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  if (loading) {
    return (
      <div style={{ padding: '20px' }}>
        <div style={{ textAlign: 'center', padding: '60px', background: '#2d3748', borderRadius: '16px' }}>
          <div style={{ fontSize: '3rem', marginBottom: '16px' }}>⏳</div>
          <p style={{ color: '#a0aec0', fontSize: '1rem' }}>Loading profile...</p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: '20px', maxWidth: '800px', margin: '0 auto' }}>
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '24px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <h2 style={{ margin: 0, color: 'white', fontSize: '2rem', fontWeight: '700' }}>My Profile</h2>
        </div>
        {!isEditing ? (
          <button
            onClick={() => setIsEditing(true)}
            style={{
              padding: '12px 24px',
              borderRadius: '10px',
              border: 'none',
              background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
              color: '#04201a',
              fontSize: '1rem',
              fontWeight: '700',
              cursor: 'pointer',
              transition: 'all 0.2s',
              boxShadow: '0 4px 12px rgba(110, 231, 183, 0.3)'
            }}
            onMouseOver={(e) => {
              e.target.style.transform = 'translateY(-2px)';
              e.target.style.boxShadow = '0 6px 16px rgba(110, 231, 183, 0.4)';
            }}
            onMouseOut={(e) => {
              e.target.style.transform = 'translateY(0)';
              e.target.style.boxShadow = '0 4px 12px rgba(110, 231, 183, 0.3)';
            }}
          >
            Edit Profile
          </button>
        ) : (
          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={() => {
                setIsEditing(false);
                loadProfile(); // Reset form
              }}
              style={{
                padding: '12px 24px',
                borderRadius: '10px',
                border: '2px solid #4a5568',
                background: 'transparent',
                color: 'white',
                fontSize: '1rem',
                fontWeight: '600',
                cursor: 'pointer',
                transition: 'all 0.2s'
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              style={{
                padding: '12px 24px',
                borderRadius: '10px',
                border: 'none',
                background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
                color: '#04201a',
                fontSize: '1rem',
                fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.2s',
                boxShadow: '0 4px 12px rgba(110, 231, 183, 0.3)'
              }}
            >
              Save Changes
            </button>
          </div>
        )}
      </div>

      {/* Personal Information */}
      <div style={{
        background: '#2d3748',
        borderRadius: '16px',
        padding: '32px',
        marginBottom: '24px',
        border: '2px solid #4a5568'
      }}>
        <h3 style={{ margin: '0 0 24px 0', color: 'white', fontSize: '1.3rem', fontWeight: '700' }}>
          Personal Information
        </h3>

        {/* Full Name */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', color: '#a0aec0', fontSize: '0.9rem', marginBottom: '8px', fontWeight: '600' }}>
            Full Name *
          </label>
          {isEditing ? (
            isNameLocked ? (
              <div style={{
                padding: '14px 16px',
                background: 'rgba(255,255,255,0.05)',
                borderRadius: '12px',
                color: 'white',
                fontSize: '1rem'
              }}>
                {fullName}
                <span style={{ marginLeft: 8, color: '#a0aec0', fontSize: '0.85rem' }}>(locked)</span>
              </div>
            ) : (
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Juan Dela Cruz"
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#e2e8f0',
                  color: '#2d3748',
                  fontSize: '1rem',
                  outline: 'none'
                }}
              />
            )
          ) : (
            <div style={{
              padding: '14px 16px',
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '12px',
              color: 'white',
              fontSize: '1rem'
            }}>
              {fullName || "Not set"}
            </div>
          )}
        </div>

        {/* Phone Number */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', color: '#a0aec0', fontSize: '0.9rem', marginBottom: '8px', fontWeight: '600' }}>
            Phone Number
          </label>
          {isEditing ? (
            <input
              type="tel"
              value={phoneNumber}
              onChange={(e) => {
                const value = e.target.value.replace(/\D/g, '');
                if (value.length <= 11) {
                  setPhoneNumber(value);
                }
              }}
              placeholder="09171234567"
              maxLength="11"
              style={{
                width: '100%',
                padding: '14px 16px',
                borderRadius: '12px',
                border: 'none',
                background: '#e2e8f0',
                color: '#2d3748',
                fontSize: '1rem',
                outline: 'none'
              }}
            />
          ) : (
            <div style={{
              padding: '14px 16px',
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '12px',
              color: 'white',
              fontSize: '1rem'
            }}>
              {phoneNumber || "Not set"}
            </div>
          )}
        </div>
      </div>

      {/* Financial Information */}
      <div style={{
        background: '#2d3748',
        borderRadius: '16px',
        padding: '32px',
        marginBottom: '24px',
        border: '2px solid #4a5568'
      }}>
        <h3 style={{ margin: '0 0 24px 0', color: 'white', fontSize: '1.3rem', fontWeight: '700' }}>
          Financial Information
        </h3>

        {/* Employment Status */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', color: '#a0aec0', fontSize: '0.9rem', marginBottom: '8px', fontWeight: '600' }}>
            Employment Status
          </label>
          {isEditing ? (
            <select
              value={employmentStatus}
              onChange={(e) => setEmploymentStatus(e.target.value)}
              style={{
                width: '100%',
                padding: '14px 16px',
                borderRadius: '12px',
                border: 'none',
                background: '#e2e8f0',
                color: employmentStatus ? '#2d3748' : '#718096',
                fontSize: '1rem',
                outline: 'none',
                cursor: 'pointer'
              }}
            >
              <option value="">Select Employment Status</option>
              <option value="Full-time">Full-time Employee</option>
              <option value="Part-time">Part-time Employee</option>
              <option value="Self-employed">Self-employed</option>
              <option value="Student">Student</option>
              <option value="Unemployed">Unemployed</option>
            </select>
          ) : (
            <div style={{
              padding: '14px 16px',
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '12px',
              color: 'white',
              fontSize: '1rem'
            }}>
              {employmentStatus || "Not set"}
            </div>
          )}
        </div>

        {/* Monthly Income */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', color: '#a0aec0', fontSize: '0.9rem', marginBottom: '8px', fontWeight: '600' }}>
            Monthly Income
          </label>
          {isEditing ? (
            <input
              type="text"
              value={displayMonthlyIncome}
              onChange={(e) => {
                const formatted = formatNumberWithCommas(e.target.value);
                setDisplayMonthlyIncome(formatted);
                setMonthlyIncome(removeCommas(formatted));
              }}
              placeholder="25,000"
              style={{
                width: '100%',
                padding: '14px 16px',
                borderRadius: '12px',
                border: 'none',
                background: '#e2e8f0',
                color: '#2d3748',
                fontSize: '1rem',
                outline: 'none'
              }}
            />
          ) : (
            <div style={{
              padding: '14px 16px',
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '12px',
              color: 'white',
              fontSize: '1rem'
            }}>
              {monthlyIncome ? formatCurrency(parseFloat(monthlyIncome) * 100) : "Not set"}
            </div>
          )}
        </div>

        {/* Bank Account */}
        <div style={{ marginBottom: '20px' }}>
          <label style={{ display: 'block', color: '#a0aec0', fontSize: '0.9rem', marginBottom: '8px', fontWeight: '600' }}>
            Bank Account Number (Optional)
          </label>
          {isEditing ? (
            <input
              type="text"
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
              placeholder="1234567890 (optional)"
              style={{
                width: '100%',
                padding: '14px 16px',
                borderRadius: '12px',
                border: 'none',
                background: '#e2e8f0',
                color: '#2d3748',
                fontSize: '1rem',
                outline: 'none'
              }}
            />
          ) : (
            <div style={{
              padding: '14px 16px',
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '12px',
              color: 'white',
              fontSize: '1rem',
              fontFamily: 'monospace'
            }}>
              {bankAccount ? `****${bankAccount.slice(-4)}` : "Not set"}
            </div>
          )}
        </div>

        {/* Identity Verified */}
        <div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: isEditing ? 'pointer' : 'default' }}>
            <input
              type="checkbox"
              checked={identityVerified}
              onChange={(e) => isEditing && setIdentityVerified(e.target.checked)}
              disabled={!isEditing}
              style={{
                width: '20px',
                height: '20px',
                cursor: isEditing ? 'pointer' : 'not-allowed',
                accentColor: '#6ee7b7'
              }}
            />
            <span style={{ color: 'white', fontSize: '1rem' }}>
              Identity Verified {identityVerified && '✓'}
            </span>
          </label>
        </div>
      </div>

      {/* Statistics */}
      {profile && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(110, 231, 183, 0.1) 0%, rgba(16, 185, 129, 0.05) 100%)',
          borderRadius: '16px',
          padding: '32px',
          border: '2px solid #6ee7b7'
        }}>
          <h3 style={{ margin: '0 0 24px 0', color: '#6ee7b7', fontSize: '1.3rem', fontWeight: '700' }}>
            📊 Your Statistics
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
            {/* Credit Score */}
            <div style={{
              background: 'rgba(110, 231, 183, 0.1)',
              padding: '20px',
              borderRadius: '12px',
              border: '2px solid #6ee7b7'
            }}>
              <div style={{ fontSize: '0.85rem', color: '#a0aec0', marginBottom: '8px' }}>⭐ CREDIT SCORE</div>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                {Number(profile.creditScore)}/1000
              </div>
            </div>

            {/* Total Borrowed */}
            <div style={{
              background: 'rgba(255,255,255,0.05)',
              padding: '20px',
              borderRadius: '12px',
              border: '1px solid #4a5568'
            }}>
              <div style={{ fontSize: '0.85rem', color: '#a0aec0', marginBottom: '8px' }}>💰 TOTAL BORROWED</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 'bold', color: 'white' }}>
                {formatCurrency(profile.totalBorrowed)}
              </div>
            </div>

            {/* Total Lent */}
            <div style={{
              background: 'rgba(255,255,255,0.05)',
              padding: '20px',
              borderRadius: '12px',
              border: '1px solid #4a5568'
            }}>
              <div style={{ fontSize: '0.85rem', color: '#a0aec0', marginBottom: '8px' }}>💵 TOTAL LENT</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 'bold', color: 'white' }}>
                {formatCurrency(profile.totalLent)}
              </div>
            </div>

            {/* Active Loans */}
            <div style={{
              background: 'rgba(255,255,255,0.05)',
              padding: '20px',
              borderRadius: '12px',
              border: '1px solid #4a5568'
            }}>
              <div style={{ fontSize: '0.85rem', color: '#a0aec0', marginBottom: '8px' }}>📊 ACTIVE LOANS</div>
              <div style={{ fontSize: '2rem', fontWeight: 'bold', color: 'white' }}>
                {Number((profile.borrowerStats && profile.borrowerStats[0] && profile.borrowerStats[0].activeLoans) ?? profile.activeLoans)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Badges Section */}
      {profile && profile.badges && profile.badges.length > 0 && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.1) 0%, rgba(245, 158, 11, 0.05) 100%)',
          borderRadius: '16px',
          padding: '32px',
          marginTop: '24px',
          border: '2px solid #fbbf24'
        }}>
          <h3 style={{ margin: '0 0 24px 0', color: '#fbbf24', fontSize: '1.3rem', fontWeight: '700' }}>
            🏆 Your Badges
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '16px' }}>
            {profile.badges.map((badge, index) => (
              <div
                key={badge.id || index}
                style={{
                  background: 'rgba(251, 191, 36, 0.1)',
                  padding: '20px',
                  borderRadius: '12px',
                  border: '2px solid #fbbf24',
                  transition: 'all 0.3s'
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.transform = 'translateY(-4px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(251, 191, 36, 0.3)';
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = 'none';
                }}
              >
                <div style={{ fontSize: '3rem', textAlign: 'center', marginBottom: '12px' }}>
                  {badge.icon || '🏅'}
                </div>
                <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#fbbf24', textAlign: 'center', marginBottom: '8px' }}>
                  {badge.name}
                </div>
                <div style={{ fontSize: '0.85rem', color: '#a0aec0', textAlign: 'center', lineHeight: '1.4', marginBottom: '12px' }}>
                  {badge.description}
                </div>
                <div style={{ fontSize: '0.75rem', color: '#718096', textAlign: 'center' }}>
                  Earned: {new Date(Number(badge.earnedAt) / 1000000).toLocaleDateString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Borrower Stats - Enhanced */}
      {profile && profile.borrowerStats && profile.borrowerStats.length > 0 && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(96, 165, 250, 0.1) 0%, rgba(59, 130, 246, 0.05) 100%)',
          borderRadius: '16px',
          padding: '32px',
          marginTop: '24px',
          border: '2px solid #60a5fa'
        }}>
          <h3 style={{ margin: '0 0 24px 0', color: '#60a5fa', fontSize: '1.3rem', fontWeight: '700' }}>
            👤 Borrower Statistics
          </h3>

          {(() => {
            const stats = profile.borrowerStats[0];
            return (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '20px' }}>
                  <div style={{ background: 'rgba(96, 165, 250, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #60a5fa' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>📊 TOTAL LOANS</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#60a5fa' }}>
                      {Number(stats.totalLoansReceived)}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(96, 165, 250, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #60a5fa' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>💰 AMOUNT BORROWED</div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#60a5fa' }}>
                      {formatCurrency(stats.totalAmountBorrowed)}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>✅ COMPLETED</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                      {Number(stats.completedLoans)}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: '1px solid #4a5568' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>🔄 ACTIVE</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'white' }}>
                      {Number(stats.activeLoans)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px' }}>
                  <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>⏱️ ON-TIME RATE</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                      {(Number(stats.onTimePaymentRatio) / 100).toFixed(1)}%
                    </div>
                  </div>

                  <div style={{ background: 'rgba(251, 191, 36, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #fbbf24' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>⏰ LATE PAYMENTS</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#fbbf24' }}>
                      {Number(stats.latePayments)}
                    </div>
                  </div>

                  <div style={{ background: Number(stats.defaultedLoans) > 0 ? 'rgba(248, 113, 113, 0.1)' : 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: `1px solid ${Number(stats.defaultedLoans) > 0 ? '#f87171' : '#4a5568'}` }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>❌ DEFAULTS</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: Number(stats.defaultedLoans) > 0 ? '#f87171' : 'white' }}>
                      {Number(stats.defaultedLoans)}
                    </div>
                  </div>

                  <div style={{ background: Number(stats.disputes) > 0 ? 'rgba(251, 191, 36, 0.1)' : 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: `1px solid ${Number(stats.disputes) > 0 ? '#fbbf24' : '#4a5568'}` }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>⚠️ DISPUTES</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: Number(stats.disputes) > 0 ? '#fbbf24' : 'white' }}>
                      {Number(stats.disputes)}
                    </div>
                  </div>
                </div>

                {stats.lastBorrowedAt && stats.lastBorrowedAt.length > 0 && (
                  <div style={{ marginTop: '16px', textAlign: 'center', color: '#a0aec0', fontSize: '0.9rem' }}>
                    Last borrowed: {new Date(Number(stats.lastBorrowedAt[0]) / 1000000).toLocaleDateString()}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Lender Stats - Enhanced */}
      {profile && profile.lenderStats && profile.lenderStats.length > 0 && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(110, 231, 183, 0.1) 0%, rgba(16, 185, 129, 0.05) 100%)',
          borderRadius: '16px',
          padding: '32px',
          marginTop: '24px',
          border: '2px solid #6ee7b7'
        }}>
          <h3 style={{ margin: '0 0 24px 0', color: '#6ee7b7', fontSize: '1.3rem', fontWeight: '700' }}>
            🤝 Lender Statistics
          </h3>

          {(() => {
            const stats = profile.lenderStats[0];
            return (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '20px' }}>
                  <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>📊 LOANS PROVIDED</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                      {Number(stats.totalLoansProvided)}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>💰 CAPITAL INVESTED</div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                      {formatCurrency(stats.totalCapitalInvested)}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(96, 165, 250, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #60a5fa' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>💵 PROFIT EARNED</div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#60a5fa' }}>
                      {formatCurrency(stats.profitEarned)}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: '1px solid #4a5568' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>🔄 ACTIVE</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'white' }}>
                      {Number(stats.activeInvestments)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px' }}>
                  <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>✅ COMPLETED</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                      {Number(stats.completedInvestments)}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(96, 165, 250, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #60a5fa' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>⚡ RESPONSE TIME</div>
                    <div style={{ fontSize: '1.3rem', fontWeight: 'bold', color: '#60a5fa' }}>
                      {(Number(stats.averageResponseTime) / 3600000000000).toFixed(1)}h
                    </div>
                  </div>

                  <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7' }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>📋 RELIABILITY</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                      {(Number(stats.confirmationReliability) / 100).toFixed(1)}%
                    </div>
                  </div>

                  <div style={{ background: Number(stats.disputesInvolved) > 0 ? 'rgba(251, 191, 36, 0.1)' : 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: `1px solid ${Number(stats.disputesInvolved) > 0 ? '#fbbf24' : '#4a5568'}` }}>
                    <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '6px' }}>⚠️ DISPUTES</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: Number(stats.disputesInvolved) > 0 ? '#fbbf24' : 'white' }}>
                      {Number(stats.disputesInvolved)}
                    </div>
                  </div>
                </div>

                {stats.lastLentAt && stats.lastLentAt.length > 0 && (
                  <div style={{ marginTop: '16px', textAlign: 'center', color: '#a0aec0', fontSize: '0.9rem' }}>
                    Last lent: {new Date(Number(stats.lastLentAt[0]) / 1000000).toLocaleDateString()}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Default Warning */}
      {profile && profile.hasDefaulted && (
        <div style={{
          background: 'rgba(248, 113, 113, 0.1)',
          borderRadius: '16px',
          padding: '24px',
          marginTop: '24px',
          border: '2px solid #f87171',
          textAlign: 'center'
        }}>
          <div style={{ fontSize: '3rem', marginBottom: '12px' }}>⚠️</div>
          <h3 style={{ margin: '0 0 12px 0', color: '#f87171', fontSize: '1.3rem', fontWeight: '700' }}>
            Account Has Defaulted Loans
          </h3>
          <p style={{ color: '#a0aec0', fontSize: '0.95rem', margin: 0 }}>
            This account has {profile.defaultedLoans ? profile.defaultedLoans.length : 0} defaulted loan(s). Please resolve outstanding obligations.
          </p>
        </div>
      )}
    </div>
  );
}
