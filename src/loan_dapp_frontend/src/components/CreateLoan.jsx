// components/CreateLoan.jsx
import React, { useState, useEffect } from "react";
import { getActor, getPrincipal } from "../services/actor";
import { canonicalizeLoan, sha256Hex } from "../utils/hash";
import { formatNumberWithCommas, removeCommas } from "../utils/formatters";
import { VALIDATION } from "../config/constants";
import Toast from "./Toast";
import { Principal } from "@dfinity/principal";
import { friendlyError, unwrapResult } from "../utils/errors";
import { termInterest } from "../utils/finance";

export default function CreateLoan({ onCreated }) {
  // Loan request state
  const [amount, setAmount] = useState("");
  const [displayAmount, setDisplayAmount] = useState("");
  const [interestRate, setInterestRate] = useState("5.0");
  const [duration, setDuration] = useState("30");
  const [collateralType, setCollateralType] = useState("NONE");
  const [collateralAmount, setCollateralAmount] = useState("");
  const [displayCollateralAmount, setDisplayCollateralAmount] = useState("");

  // Borrower information
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [employmentStatus, setEmploymentStatus] = useState("");
  const [monthlyIncome, setMonthlyIncome] = useState("");
  const [displayMonthlyIncome, setDisplayMonthlyIncome] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [infoConfirmed, setInfoConfirmed] = useState(false);

  // Lender selection
  const [lenderPrincipal, setLenderPrincipal] = useState("");
  const [testMode, setTestMode] = useState(false); // Development testing mode

  // UI state
  const [currentStep, setCurrentStep] = useState("lender"); // "lender", "borrower", "loan", "terms", "confirm", "complete"
  const [status, setStatus] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [loanId, setLoanId] = useState(null);
  const [agreementAccepted, setAgreementAccepted] = useState(false);

  // Toast notification state
  const [toast, setToast] = useState(null);

  // Profile state
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [hasExistingProfile, setHasExistingProfile] = useState(false);
  const [limit, setLimit] = useState(null); // { maxAmount, availableAmount, isVerified, hasDefaulted }

  // Load user profile on mount
  useEffect(() => {
    const loadProfile = async () => {
      try {
        const actor = getActor();

        const principalStr = getPrincipal();
        const principalObj = Principal.fromText(principalStr);

        // How much this account may still borrow, as the canister will enforce it
        actor.getMyLoanLimit().then(setLimit).catch(() => {});

        const profileResult = await actor.getAccount(principalObj);
        if (profileResult && profileResult.length > 0) {
          const profile = profileResult[0];
          // Check if user has completed their profile (has fullName) - handle as optional array
          const fullNameVal = (profile.fullName && Array.isArray(profile.fullName) && profile.fullName.length > 0) ? profile.fullName[0] : (profile.fullName || "");

          if (fullNameVal && fullNameVal.trim().length > 0) {
            setHasExistingProfile(true);
            // Pre-fill the form with existing data - handle optional fields as arrays from Motoko
            setFullName(fullNameVal);
            setPhoneNumber(profile.phoneNumber && profile.phoneNumber.length > 0 ? profile.phoneNumber[0] : "");
            setEmploymentStatus(profile.employmentStatus && profile.employmentStatus.length > 0 ? profile.employmentStatus[0] : "");
            const incomeValue = profile.monthlyIncome && profile.monthlyIncome.length > 0 ? Number(profile.monthlyIncome[0]).toString() : "";
            setMonthlyIncome(incomeValue);
            setDisplayMonthlyIncome(incomeValue ? formatNumberWithCommas(incomeValue) : "");
            setBankAccount(profile.bankAccount && profile.bankAccount.length > 0 ? profile.bankAccount[0] : "");
          }
        }
      } catch (err) {
      } finally {
        setProfileLoaded(true);
      }
    };

    loadProfile();
  }, []);

  const validateLenderInfo = () => {
    if (!lenderPrincipal.trim()) return "Please enter the lender's Internet Identity Principal";
    let parsed;
    try {
      parsed = Principal.fromText(lenderPrincipal.trim());
    } catch {
      return "That is not a valid principal. Copy it exactly from the lender's Lendify header.";
    }
    if (parsed.isAnonymous()) return "Choose a real lender, not the anonymous principal";
    if (parsed.toText() === getPrincipal()) return "You cannot request a loan from yourself";
    return null;
  };

  const validateBorrowerInfo = () => {
    if (!fullName.trim()) return "Please provide your full name";
    if (fullName.trim().length < VALIDATION.MIN_NAME_LENGTH) return `Full name must be at least ${VALIDATION.MIN_NAME_LENGTH} characters`;
    if (!phoneNumber.trim()) return "Please provide your phone number";
    if (phoneNumber.length !== VALIDATION.PHONE_LENGTH) return `Phone number must be exactly ${VALIDATION.PHONE_LENGTH} digits (${VALIDATION.PHONE_PREFIX}XX-XXX-XXXX)`;
    if (!phoneNumber.startsWith(VALIDATION.PHONE_PREFIX)) return `Phone number must start with ${VALIDATION.PHONE_PREFIX}`;
    if (!employmentStatus.trim()) return "Please provide your employment status";
    if (!monthlyIncome || parseFloat(monthlyIncome) <= 0) return "Please provide your monthly income";
    // Bank account is now optional
    if (!infoConfirmed) return "Please confirm that your information is accurate";
    return null;
  };

  const validateLoanForm = () => {
    const amountNum = parseFloat(amount);
    const rateNum = parseFloat(interestRate);
    const durationNum = parseInt(duration);
    const collateralNum = collateralType !== "NONE" ? parseFloat(collateralAmount) : 0;

    if (!amount || amountNum <= 0) return "Please enter a valid loan amount";
    if (limit && amountNum > Number(limit.availableAmount)) {
      return `You can borrow up to ₱${Number(limit.availableAmount).toLocaleString('en-PH')} right now.`;
    }
    if (limit && !limit.isVerified && collateralType === "NONE") return "Unverified accounts must pledge collateral. Ask the administrator to verify your identity for unsecured loans.";
    if (!interestRate || rateNum < 0 || rateNum > VALIDATION.MAX_INTEREST_RATE) return `Please enter a valid interest rate (0-${VALIDATION.MAX_INTEREST_RATE}%)`;
    if (!duration || durationNum < VALIDATION.MIN_DURATION_DAYS || durationNum > VALIDATION.MAX_DURATION_DAYS) return `Please enter a valid duration (${VALIDATION.MIN_DURATION_DAYS}-${VALIDATION.MAX_DURATION_DAYS} days)`;
    if (collateralType !== "NONE" && (!collateralAmount || collateralNum <= 0)) {
      return "Please enter a valid collateral amount";
    }

    return null;
  };

  const handleLenderNext = () => {
    const error = validateLenderInfo();
    if (error) {
      setStatus(error);
      return;
    }
    // Skip borrower step if user already has a profile
    if (hasExistingProfile) {
      setCurrentStep("loan");
    } else {
      setCurrentStep("borrower");
    }
    setStatus("");
  };

  const handleBorrowerNext = () => {
    const error = validateBorrowerInfo();
    if (error) {
      setStatus(error);
      return;
    }
    setCurrentStep("loan");
    setStatus("");
  };

  const handleLoanNext = () => {
    const error = validateLoanForm();
    if (error) {
      setStatus(error);
      return;
    }
    setCurrentStep("terms");
    setStatus("");
  };

  const handleTermsNext = () => {
    if (!agreementAccepted) {
      setStatus("Please accept the agreement terms to continue");
      return;
    }
    setCurrentStep("confirm");
  };

  const handleCreateLoanRequest = async () => {
    setIsLoading(true);
    try {
      const actor = getActor();

      // First, save/update user profile
      const monthlyIncomeInPesos = Math.round(parseFloat(monthlyIncome));
      const maskedBank = bankAccount && bankAccount.trim().length > 0
        ? `****${bankAccount.trim().slice(-4)}`
        : "";

      unwrapResult(await actor.updateBorrowerProfile(
        fullName,
        phoneNumber,
        employmentStatus,
        BigInt(monthlyIncomeInPesos),
        maskedBank
      ));

      // Update the hasExistingProfile flag so it skips this step next time
      setHasExistingProfile(true);

      const amountInPesos = Math.round(parseFloat(amount));
      const rateInBasisPoints = Math.round(parseFloat(interestRate) * 100);
      const durationInDays = parseInt(duration);
      const collateralInPesos = collateralType !== "NONE" ? Math.round(parseFloat(collateralAmount)) : 0;

      const lenderPrincipalId = Principal.fromText(lenderPrincipal.trim());

      const contractId = await actor.createLoanRequest(
        amountInPesos,
        rateInBasisPoints,
        durationInDays,
        "", // Empty purpose for privacy
        collateralType,
        collateralInPesos,
        lenderPrincipalId  // Send directly to specified lender
      );

      // Check if backend returned an error
      if (contractId.startsWith("ERROR:")) {
        const errorMsg = contractId.substring(6); // Remove "ERROR:" prefix
        throw new Error(errorMsg);
      }

      // Contract id format: CONTRACT_{id}_{borrower}; show the number
      setLoanId(contractId.split('_')[1] ?? contractId);
      setToast({
        message: "Loan created successfully!",
        type: "success"
      });

      // Reset form
      setAmount("");
      setDisplayAmount("");
      setInterestRate("5.0");
      setDuration("30");
      setCollateralType("NONE");
      setCollateralAmount("");
      setDisplayCollateralAmount("");
      setFullName("");
      setPhoneNumber("");
      setEmploymentStatus("");
      setMonthlyIncome("");
      setDisplayMonthlyIncome("");
      setBankAccount("");
      setAgreementAccepted(false);
      setLenderPrincipal("");
      setCurrentStep("lender");
      setStatus("");

      // The new request counts against the borrowing limit, so refresh it
      actor.getMyLoanLimit().then(setLimit).catch(() => {});

      onCreated && onCreated();

    } catch (err) {
      const message = friendlyError(err, "Failed to create the loan request.");
      setStatus(message);
      setToast({ message, type: "error" });
    } finally {
      setIsLoading(false);
    }
  };

  const formatCurrency = (value) => {
    const num = parseFloat(value);
    return isNaN(num) ? "₱0.00" : `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const calculateLoanDetails = () => {
    const principal = parseFloat(amount) || 0;
    const annualRate = parseFloat(interestRate) || 0;
    const days = parseInt(duration) || 0;

    if (principal <= 0 || annualRate < 0 || days <= 0) {
      return { totalInterest: 0, totalPayment: 0, dailyPayment: 0 };
    }

    // Same rule and rounding as the canister: simple interest on the principal,
    // rounded to the nearest peso, repaid in one payment at the end of the term
    const totalInterest = termInterest(Math.round(principal), Math.round(annualRate * 100), days);
    const totalPayment = Math.round(principal) + totalInterest;
    const dailyPayment = totalPayment / days;

    return { totalInterest, totalPayment, dailyPayment };
  };

  const getRiskColor = () => {
    if (collateralType === "NONE") return "#f59e0b"; // yellow for medium risk
    const collateralRatio = (parseFloat(collateralAmount) || 0) / (parseFloat(amount) || 1);
    if (collateralRatio >= 1) return "#10b981"; // green
    if (collateralRatio >= 0.5) return "#f59e0b"; // yellow
    return "#ef4444"; // red
  };

  const getRiskLevel = () => {
    if (collateralType === "NONE") return "MEDIUM RISK"; // No collateral = medium risk
    const collateralRatio = (parseFloat(collateralAmount) || 0) / (parseFloat(amount) || 1);
    if (collateralRatio >= 1) return "LOW RISK";
    if (collateralRatio >= 0.5) return "MEDIUM RISK";
    return "HIGH RISK";
  };



  // Lender Selection Step
  if (currentStep === "lender") {
    return (
      <>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <div className="card" style={{
          marginBottom: 12,
          background: '#2d3748',
          padding: '32px',
          borderRadius: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Connect with Your Lender</h3>
          </div>
          <p style={{ color: '#a0aec0', marginBottom: '32px', fontSize: '1rem', lineHeight: '1.6' }}>
            To send your private loan request, enter unique decencalized ID of your chosen lender.
          </p>

          <div style={{ marginBottom: 24 }}>
            <label style={{ display: 'block', color: 'white', fontSize: '1rem', fontWeight: '400', marginBottom: '12px' }}>
              Lender's Unique Principal ID *
            </label>
            <input
              type="text"
              placeholder="Enter the 60-character Principal ID..."
              value={lenderPrincipal}
              onChange={(e) => setLenderPrincipal(e.target.value)}
              style={{
                width: '100%',
                padding: '16px 20px',
                borderRadius: '12px',
                border: '2px solid #4a5568',
                background: 'transparent',
                color: "#a0aec0",
                fontSize: "1rem",
                outline: 'none'
              }}
            />
          </div>

          <div style={{
            background: 'rgba(110, 231, 183, 0.1)',
            border: '2px solid #6ee7b7',
            borderRadius: '12px',
            padding: '20px',
            marginBottom: '24px'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                background: '#6ee7b7',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontSize: '20px'
              }}>🔒</div>
              <div>
                <p style={{ margin: '0 0 8px 0', fontSize: '1.1rem', color: 'white', fontWeight: '700' }}>
                  Loan Request is Private & Secure
                </p>
                <p style={{ margin: 0, fontSize: '0.95rem', color: '#cbd5e0', lineHeight: '1.6' }}>
                  Your request is secured by Principal ID and is only visible to you and the specified lender.
                </p>
              </div>
            </div>
          </div>

          {status && <div style={{
            background: 'rgba(239, 68, 68, 0.2)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            borderRadius: '8px',
            padding: '12px',
            marginBottom: 16,
            color: "#fca5a5",
            fontSize: "0.9rem"
          }}>{status}</div>}

          <button
            onClick={handleLenderNext}
            style={{
              width: '100%',
              padding: '18px',
              borderRadius: '12px',
              border: 'none',
              background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
              color: '#04201a',
              fontSize: '1.1rem',
              fontWeight: '700',
              cursor: 'pointer',
              transition: 'all 0.2s',
              marginBottom: '32px',
              boxShadow: '0 4px 15px rgba(110, 231, 183, 0.3)'
            }}
            onMouseOver={(e) => {
              e.target.style.transform = 'translateY(-2px)';
              e.target.style.boxShadow = '0 6px 20px rgba(110, 231, 183, 0.4)';
            }}
            onMouseOut={(e) => {
              e.target.style.transform = 'translateY(0)';
              e.target.style.boxShadow = '0 4px 15px rgba(110, 231, 183, 0.3)';
            }}
          >
            Continue →
          </button>
        </div>
      </>
    );
  }

  // Borrower Information Step
  if (currentStep === "borrower") {
    return (
      <>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <div className="card" style={{
          marginBottom: 12,
          background: '#2d3748',
          padding: '32px',
          borderRadius: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
            <div style={{ fontSize: '2.5rem' }}>👤</div>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>
              {hasExistingProfile ? 'Your Profile Information' : 'Complete Your Profile'}
            </h3>
          </div>
          <p style={{ color: '#a0aec0', marginBottom: '32px', fontSize: '1rem', lineHeight: '1.6' }}>
            {hasExistingProfile
              ? 'Review your profile information below. You can update these details anytime in the Profile tab.'
              : 'Create your profile to get started. This information will be saved and used for all your loans.'}
          </p>

          {hasExistingProfile && (
            <div style={{
              padding: '16px',
              background: 'rgba(110, 231, 183, 0.1)',
              borderRadius: '8px',
              border: '1px solid rgba(110, 231, 183, 0.3)',
              marginBottom: '24px'
            }}>
              <p style={{ margin: 0, color: '#6ee7b7', fontSize: '0.95rem' }}>
                ✓ Profile loaded! Fields are pre-filled with your saved information.
                <br />
                <span style={{ fontSize: '0.85rem', color: '#a0aec0' }}>
                  To update your profile permanently, go to the Profile tab after creating this loan.
                </span>
              </p>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 20 }}>
            <label style={{ color: 'white', fontSize: '1rem', fontWeight: '400', paddingTop: '14px' }}>
              Full Name *
            </label>
            <input
              type="text"
              placeholder="Juan Dela Cruz"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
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
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 20 }}>
            <label style={{ color: 'white', fontSize: '1rem', fontWeight: '400', paddingTop: '14px' }}>
              Phone Number *
            </label>
            <input
              type="tel"
              placeholder="09XX-XXX-XXXX"
              value={phoneNumber}
              onChange={(e) => {
                const value = e.target.value.replace(/\D/g, '');
                if (value.length <= 11) {
                  setPhoneNumber(value);
                }
              }}
              maxLength="11"
              pattern="[0-9]*"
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
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 20 }}>
            <label style={{ color: 'white', fontSize: '1rem', fontWeight: '400', paddingTop: '14px' }}>
              Employment Status *
            </label>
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
                cursor: 'pointer',
                appearance: 'none',
                backgroundImage: "url(\"data:image/svg+xml;charset=UTF-8,%3csvg width='14' height='8' viewBox='0 0 14 8' fill='none' xmlns='http://www.w3.org/2000/svg'%3e%3cpath d='M1 1l6 6 6-6' stroke='%232d3748' stroke-width='2' stroke-linecap='round'/%3e%3c/svg%3e\")",
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 16px center'
              }}
            >
              <option value="">Select Employment Status</option>
              <option value="Full-time">Full-time Employee</option>
              <option value="Part-time">Part-time Employee</option>
              <option value="Self-employed">Self-employed</option>
              <option value="Student">Student</option>
              <option value="Unemployed">Unemployed</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 20 }}>
            <label style={{ color: 'white', fontSize: '1rem', fontWeight: '400', paddingTop: '14px' }}>
              Monthly Income (₱)
            </label>
            <div>
              <input
                type="text"
                placeholder="e.g., 25,000.00"
                value={displayMonthlyIncome}
                onChange={(e) => {
                  const value = e.target.value;
                  const numericValue = removeCommas(value);
                  if (numericValue === '' || /^\d*\.?\d*$/.test(numericValue)) {
                    setMonthlyIncome(numericValue);
                    setDisplayMonthlyIncome(formatNumberWithCommas(value));
                  }
                }}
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
                className="no-spinner"
              />
              {monthlyIncome && (
                <div style={{
                  marginTop: "8px",
                  fontSize: "1rem",
                  color: "#6ee7b7",
                  fontWeight: "600",
                  padding: '10px 12px',
                  background: 'rgba(110, 231, 183, 0.1)',
                  borderRadius: '8px',
                  border: '1px solid #6ee7b7'
                }}>
                  {(() => {
                    const num = parseFloat(monthlyIncome);
                    return isNaN(num) ? "" : `Monthly Income: ₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                  })()}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 20 }}>
            <label style={{ color: 'white', fontSize: '1rem', fontWeight: '400', paddingTop: '14px' }}>
              Bank Account Number (Optional)
            </label>
            <input
              type="text"
              placeholder="Enter account number (optional)..."
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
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
          </div>

          <div style={{
            background: 'rgba(110, 231, 183, 0.1)',
            border: '2px solid #6ee7b7',
            borderRadius: '12px',
            padding: '20px',
            marginBottom: '24px'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                background: '#6ee7b7',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                fontSize: '20px'
              }}>🔒</div>
              <div>
                <p style={{ margin: '0 0 8px 0', fontSize: '1.1rem', color: 'white', fontWeight: '700' }}>
                  Your Data Privacy
                </p>
                <p style={{ margin: 0, fontSize: '0.95rem', color: '#cbd5e0', lineHeight: '1.6' }}>
                  Your contact and income details are stored in the Lendify canister and are not shown to other users. The lender you choose sees your name, credit score and verification status.
                </p>
              </div>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px', cursor: 'pointer' }}>
            <div style={{
              width: '24px',
              height: '24px',
              border: '2px solid #6ee7b7',
              borderRadius: '4px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: infoConfirmed ? '#6ee7b7' : 'transparent',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}>
              {infoConfirmed && <span style={{ color: '#04201a', fontSize: '16px', fontWeight: 'bold' }}>✓</span>}
            </div>
            <input
              type="checkbox"
              checked={infoConfirmed}
              onChange={(e) => setInfoConfirmed(e.target.checked)}
              style={{ display: 'none' }}
            />
            <span style={{ color: 'white', fontSize: '1rem' }}>
              I confirm all information is accurate and truthful.
            </span>
          </label>

          <small style={{ display: 'block', color: '#a0aec0', fontSize: '0.9rem', marginBottom: '24px' }}>
            💡 Tip: Use Internet Identity to create secure, decentralized accounts
          </small>

          {status && <div style={{
            color: "#f87171",
            marginBottom: 16,
            fontSize: "0.95rem",
            background: "rgba(248, 113, 113, 0.1)",
            padding: "12px",
            borderRadius: "8px",
            border: "1px solid #f87171"
          }}>{status}</div>}

          <button
            onClick={handleBorrowerNext}
            style={{
              width: '100%',
              padding: '18px',
              borderRadius: '12px',
              border: 'none',
              background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
              color: '#04201a',
              fontSize: '1.1rem',
              fontWeight: '700',
              cursor: 'pointer',
              transition: 'all 0.2s',
              boxShadow: '0 4px 15px rgba(110, 231, 183, 0.3)'
            }}
            onMouseOver={(e) => {
              e.target.style.transform = 'translateY(-2px)';
              e.target.style.boxShadow = '0 6px 20px rgba(110, 231, 183, 0.4)';
            }}
            onMouseOut={(e) => {
              e.target.style.transform = 'translateY(0)';
              e.target.style.boxShadow = '0 4px 15px rgba(110, 231, 183, 0.3)';
            }}
          >
            Continue to Loan Details →
          </button>
        </div>
      </>
    );
  }

  // Loan Agreement/Terms Step
  if (currentStep === "terms") {
    const loanDetails = calculateLoanDetails();

    return (
      <>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <div className="card" style={{
          marginBottom: 12,
          background: '#2d3748',
          padding: '32px',
          borderRadius: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Loan Agreement Terms</h3>
          </div>
          <p style={{ color: '#a0aec0', marginBottom: '32px', fontSize: '1rem', lineHeight: '1.6' }}>
            Review and accept the loan agreement terms before submitting your request.
          </p>

          <div style={{
            background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
            border: "2px solid #4a5568",
            borderRadius: "12px",
            padding: "24px",
            marginBottom: "24px",
            color: "white"
          }}>
            <h4 style={{ margin: "0 0 20px 0", color: "#6ee7b7", fontSize: "1.2rem", fontWeight: "600", display: "flex", alignItems: "center", gap: "8px" }}>
              <span>📊</span> Smart Contract Terms
            </h4>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "20px" }}>
              <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "4px" }}>Loan Amount</div>
                <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#6ee7b7" }}>{formatCurrency(amount)}</div>
              </div>
              <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "4px" }}>Interest Rate</div>
                <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#fbbf24" }}>{interestRate}%</div>
              </div>
              <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "4px" }}>Duration</div>
                <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#60a5fa" }}>{duration} days</div>
              </div>
              <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "4px" }}>Total Interest</div>
                <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#f87171" }}>{formatCurrency(loanDetails.totalInterest)}</div>
              </div>
            </div>

            <div style={{ background: "rgba(110, 231, 183, 0.1)", border: "2px solid #6ee7b7", borderRadius: "8px", padding: "16px", marginBottom: "16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "1rem", fontWeight: "500" }}>Total Repayment Amount</span>
                <span style={{ fontSize: "1.5rem", fontWeight: "700", color: "#6ee7b7" }}>{formatCurrency(loanDetails.totalPayment)}</span>
              </div>
            </div>

            <div style={{ background: "rgba(96, 165, 250, 0.1)", border: "1px solid #60a5fa", borderRadius: "8px", padding: "12px" }}>
              <div style={{ fontSize: "0.9rem", color: "#a0aec0" }}>
                One payment, due {duration} days after the lender accepts your request.
              </div>
            </div>
          </div>

          <div style={{
            background: "#1a202c",
            borderRadius: "12px",
            padding: "20px",
            marginBottom: "24px",
            border: "1px solid #4a5568"
          }}>
            <h4 style={{ margin: "0 0 16px 0", color: "#fbbf24", fontSize: "1rem", fontWeight: "600" }}>
              📜 Terms and Conditions
            </h4>

            <div style={{ fontSize: "0.9rem", lineHeight: "1.7", color: "#cbd5e0" }}>
              <div style={{ marginBottom: "12px", display: "flex", gap: "12px" }}>
                <span style={{ color: "#6ee7b7", fontWeight: "700", minWidth: "24px" }}>1.</span>
                <div><strong style={{ color: "white" }}>Repayment:</strong> You agree to repay {formatCurrency(loanDetails.totalPayment)} in one payment, {duration} days after the lender accepts. Payments are made outside the app and recorded here for the lender to confirm.</div>
              </div>
              <div style={{ marginBottom: "12px", display: "flex", gap: "12px" }}>
                <span style={{ color: "#6ee7b7", fontWeight: "700", minWidth: "24px" }}>2.</span>
                <div><strong style={{ color: "white" }}>Late Payment:</strong> After the due date a late charge accrues each day at your interest rate plus 5% a year, and your credit score drops.</div>
              </div>
              <div style={{ marginBottom: "12px", display: "flex", gap: "12px" }}>
                <span style={{ color: "#6ee7b7", fontWeight: "700", minWidth: "24px" }}>3.</span>
                <div><strong style={{ color: "white" }}>Default:</strong> The lender may mark an overdue loan as defaulted, and may claim any collateral 7 days after the due date. A default blocks you from borrowing again.</div>
              </div>
              <div style={{ marginBottom: "12px", display: "flex", gap: "12px" }}>
                <span style={{ color: "#6ee7b7", fontWeight: "700", minWidth: "24px" }}>4.</span>
                <div><strong style={{ color: "white" }}>Collateral:</strong> {collateralType === "NONE" ? "No collateral provided - unsecured loan." : `${collateralType} worth ${formatCurrency(collateralAmount)}`}</div>
              </div>
              <div style={{ marginBottom: "12px", display: "flex", gap: "12px" }}>
                <span style={{ color: "#6ee7b7", fontWeight: "700", minWidth: "24px" }}>5.</span>
                <div><strong style={{ color: "white" }}>Smart Contract:</strong> Enforced by blockchain technology on Internet Computer.</div>
              </div>
              <div style={{ display: "flex", gap: "12px" }}>
                <span style={{ color: "#6ee7b7", fontWeight: "700", minWidth: "24px" }}>6.</span>
                <div><strong style={{ color: "white" }}>Disputes:</strong> Resolved through platform's arbitration system.</div>
              </div>
            </div>
          </div>

          <div style={{
            background: "rgba(110, 231, 183, 0.1)",
            border: "2px solid #6ee7b7",
            borderRadius: "12px",
            padding: "20px",
            marginBottom: "24px"
          }}>
            <label style={{ display: "flex", alignItems: "flex-start", gap: "12px", cursor: "pointer" }} onClick={() => setAgreementAccepted(!agreementAccepted)}>
              <div style={{
                minWidth: '28px',
                width: '28px',
                height: '28px',
                border: '2px solid #6ee7b7',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: agreementAccepted ? '#6ee7b7' : 'transparent',
                cursor: 'pointer',
                transition: 'all 0.2s',
                marginTop: '2px'
              }}>
                {agreementAccepted && <span style={{ color: '#04201a', fontSize: '18px', fontWeight: 'bold' }}>✓</span>}
              </div>
              <span style={{ color: "white", fontSize: "0.95rem", lineHeight: "1.5" }}>
                I have read, understood, and agree to the loan agreement terms and conditions.
                I understand this creates a legally binding smart contract on the Internet Computer blockchain.
              </span>
            </label>
          </div>

          {status && <div style={{
            color: "#f87171",
            marginBottom: 16,
            fontSize: "0.95rem",
            background: "rgba(248, 113, 113, 0.1)",
            padding: "12px",
            borderRadius: "8px",
            border: "1px solid #f87171"
          }}>{status}</div>}

          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
            <button
              onClick={() => setCurrentStep("loan")}
              style={{
                background: "transparent",
                border: "2px solid #4a5568",
                color: "white",
                padding: "14px 24px",
                borderRadius: "10px",
                fontSize: "1rem",
                fontWeight: "600",
                cursor: "pointer",
                transition: "all 0.2s"
              }}
              onMouseOver={(e) => e.target.style.background = "#4a5568"}
              onMouseOut={(e) => e.target.style.background = "transparent"}
            >
              ← Back to Loan Details
            </button>
            <button
              onClick={handleTermsNext}
              disabled={!agreementAccepted}
              style={{
                background: agreementAccepted ? "#6ee7b7" : "#4a5568",
                border: "none",
                color: agreementAccepted ? "#04201a" : "#a0aec0",
                padding: "14px 32px",
                borderRadius: "10px",
                fontSize: "1rem",
                fontWeight: "700",
                cursor: agreementAccepted ? "pointer" : "not-allowed",
                minWidth: "200px",
                transition: "all 0.2s"
              }}
            >
              Accept & Continue →
            </button>
          </div>
        </div>
      </>
    );
  }

  if (currentStep === "loan") {
    const loanDetails = calculateLoanDetails();

    return (
      <>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <div className="card" style={{
          marginBottom: 12,
          background: '#2d3748',
          padding: '32px',
          borderRadius: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Define Your Loan Request</h3>
          </div>
          <p style={{ color: '#a0aec0', marginBottom: '32px', fontSize: '1rem', lineHeight: '1.6' }}>
            Tell your lender what you need. Only the lender you chose can see this request.
          </p>

          {limit && (
            <div style={{
              marginBottom: 24,
              padding: '14px 16px',
              borderRadius: 12,
              background: limit.hasDefaulted ? 'rgba(248, 113, 113, 0.12)' : 'rgba(110, 231, 183, 0.1)',
              border: `2px solid ${limit.hasDefaulted ? '#f87171' : '#6ee7b7'}`,
              color: 'white',
              lineHeight: 1.6
            }}>
              {limit.hasDefaulted ? (
                <strong>You have a defaulted loan, so new requests are blocked.</strong>
              ) : (
                <>
                  <strong>You can borrow up to ₱{Number(limit.availableAmount).toLocaleString('en-PH')} right now</strong>
                  <span style={{ color: '#a0aec0' }}> (limit ₱{Number(limit.maxAmount).toLocaleString('en-PH')}, ₱{Number(limit.openExposure).toLocaleString('en-PH')} already committed).</span>
                  {!limit.isVerified && (
                    <div style={{ color: '#fbbf24', fontSize: '0.9rem' }}>
                      Your identity is not verified, so you must pledge collateral. Ask the administrator to verify you for a higher limit and unsecured loans.
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          <hr style={{ border: 'none', borderTop: '1px solid #4a5568', margin: '24px 0' }} />

          {/* SECTION 1: Loan Amount & Period */}
          <div style={{ marginBottom: 24 }}>
            <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: "0 0 20px 0", color: "white", fontSize: "1.1rem", fontWeight: "600" }}>
              <span>✂️</span> Loan Amount & Period
            </h4>

            <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 16 }}>
              <label style={{ color: 'white', fontSize: '1rem', paddingTop: '14px' }}>Loan Amount (₱) *</label>
              <div>
                <input
                  type="text"
                  placeholder="e.g., 50,000.00"
                  value={displayAmount}
                  onChange={(e) => {
                    const value = e.target.value;
                    const numericValue = removeCommas(value);
                    if (numericValue === '' || /^\d*\.?\d*$/.test(numericValue)) {
                      setAmount(numericValue);
                      setDisplayAmount(formatNumberWithCommas(value));
                    }
                  }}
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
                  className="no-spinner"
                />
                {amount && (
                  <div style={{
                    marginTop: "8px",
                    fontSize: "1rem",
                    color: "#6ee7b7",
                    fontWeight: "600",
                    padding: '10px 12px',
                    background: 'rgba(110, 231, 183, 0.1)',
                    borderRadius: '8px',
                    border: '1px solid #6ee7b7'
                  }}>
                    {(() => {
                      const num = parseFloat(amount);
                      return isNaN(num) ? "" : `Amount: ₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                    })()}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 8 }}>
              <label style={{ color: 'white', fontSize: '1rem', paddingTop: '14px' }}>Desired Interest Rate* <br />
                <small style={{ color: '#a0aec0', fontSize: '0.85rem' }}>Annual %</small>
              </label>
              <div>
                <input
                  type="number"
                  placeholder="5.0"
                  value={interestRate}
                  onChange={(e) => setInterestRate(e.target.value)}
                  min="0.1"
                  max="36"
                  step="0.5"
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
                  onWheel={(e) => e.target.blur()}
                  className="no-spinner"
                />
                <small style={{ display: 'block', color: '#a0aec0', fontSize: '0.85rem', marginTop: '8px' }}>
                  This is your *proposed* interest rate. Lenders offer different terms.
                </small>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'center', marginBottom: 16, marginTop: 24 }}>
              <label style={{ color: 'white', fontSize: '1rem' }}>
                Loan Period<br />
                <small style={{ color: '#a0aec0', fontSize: '0.85rem' }}>In Days</small>
              </label>
              <input
                type="text"
                placeholder="Days (Min: 7, Max 1965)"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#e2e8f0',
                  color: '#2d3748',
                  fontSize: '1rem',
                  outline: 'none'
                }}
              />
            </div>
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid #4a5568', margin: '24px 0' }} />

          {/* SECTION 2: Collateral & Security */}
          <div style={{ marginBottom: 24 }}>
            <h4 style={{ margin: "0 0 16px 0", color: "white", fontSize: "1rem", fontWeight: "600" }}>
              🛡️ Collateral & Security
            </h4>

            <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: '16px', alignItems: 'start', marginBottom: 20 }}>
              <label style={{ color: 'white', fontSize: '1rem', paddingTop: '14px' }}>
                Collateral Type
              </label>
              <select
                value={collateralType}
                onChange={(e) => setCollateralType(e.target.value)}
                style={{
                  padding: '14px 20px',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#e2e8f0',
                  color: '#2d3748',
                  fontSize: '1rem',
                  outline: 'none',
                  cursor: 'pointer',
                  appearance: 'none',
                  backgroundImage: "url(\"data:image/svg+xml;charset=UTF-8,%3csvg width='14' height='8' viewBox='0 0 14 8' fill='none' xmlns='http://www.w3.org/2000/svg'%3e%3cpath d='M1 1l6 6 6-6' stroke='%232d3748' stroke-width='2' stroke-linecap='round'/%3e%3c/svg%3e\")",
                  backgroundRepeat: 'no-repeat',
                  backgroundPosition: 'right 16px center',
                  paddingRight: '40px'
                }}
              >
                <option value="NONE">💰 No Collateral (Unsecured Loan)</option>
                <option value="PROPERTY">🏠 Real Estate Property</option>
                <option value="VEHICLE">🚗 Vehicle (Car/Motorcycle)</option>
                <option value="JEWELRY">💍 Jewelry & Gold</option>
                <option value="ELECTRONICS">📱 Electronics & Gadgets</option>
                <option value="BUSINESS_ASSET">🏭 Business Equipment</option>
                <option value="CRYPTO">₿ Cryptocurrency</option>
                <option value="OTHER">📦 Other Valuable Assets</option>
              </select>
            </div>

            {collateralType && collateralType !== 'NONE' && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: '200px 1fr',
                gap: '16px',
                alignItems: 'start',
                animation: 'slideIn 0.3s ease-out',
                overflow: 'hidden'
              }}>
                <label style={{ color: 'white', fontSize: '1rem', paddingTop: '14px' }}>
                  Collateral Value (₱) *
                </label>
                <div>
                  <input
                    type="text"
                    placeholder="e.g., 100,000.00"
                    value={displayCollateralAmount}
                    onChange={(e) => {
                      const value = e.target.value;
                      const numericValue = removeCommas(value);
                      if (numericValue === '' || /^\d*\.?\d*$/.test(numericValue)) {
                        setCollateralAmount(numericValue);
                        setDisplayCollateralAmount(formatNumberWithCommas(value));
                      }
                    }}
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
                    className="no-spinner"
                  />
                  {collateralAmount && (
                    <div style={{
                      marginTop: "8px",
                      fontSize: "1rem",
                      color: "#6ee7b7",
                      fontWeight: "600",
                      padding: '10px 12px',
                      background: 'rgba(110, 231, 183, 0.1)',
                      borderRadius: '8px',
                      border: '1px solid #6ee7b7'
                    }}>
                      {(() => {
                        const num = parseFloat(collateralAmount);
                        return isNaN(num) ? "" : `Collateral Value: ₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                      })()}
                    </div>
                  )}
                  <small style={{ display: 'block', color: '#a0aec0', fontSize: '0.85rem', marginTop: '8px' }}>
                    Minimum collateral value: ₱1,000. Higher collateral may qualify for lower rates.
                  </small>
                </div>
              </div>
            )}
          </div>

          <hr style={{ border: 'none', borderTop: '1px solid #4a5568', margin: '24px 0' }} />

          {/* SECTION 4: Loan Preview */}
          {amount && duration && interestRate && (
            <div style={{
              padding: 24,
              background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
              border: "2px solid #4a5568",
              borderRadius: 12,
              marginBottom: 20
            }}>
              <h4 style={{ margin: "0 0 20px 0", color: "#6ee7b7", fontSize: "1.2rem", fontWeight: "600", display: "flex", alignItems: "center", gap: "8px" }}>
                <span>📊</span> Loan Summary
              </h4>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
                <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                  <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginBottom: 4 }}>💵 Principal Amount</div>
                  <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#6ee7b7" }}>
                    {formatCurrency(amount)}
                  </div>
                </div>
                <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                  <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginBottom: 4 }}>📈 Total Interest</div>
                  <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#f87171" }}>
                    {formatCurrency(loanDetails.totalInterest)}
                  </div>
                </div>
                <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                  <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginBottom: 4 }}>💰 Total Repayment</div>
                  <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#fbbf24" }}>
                    {formatCurrency(loanDetails.totalPayment)}
                  </div>
                </div>
                <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                  <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginBottom: 4 }}>📅 Average cost per day</div>
                  <div style={{ fontSize: "1.3rem", fontWeight: "700", color: "#60a5fa" }}>
                    {formatCurrency(loanDetails.dailyPayment)}
                  </div>
                </div>
              </div>

              <div style={{
                padding: 14,
                background: "rgba(" + (getRiskColor() === "#10b981" ? "16, 185, 129" : getRiskColor() === "#f59e0b" ? "245, 158, 11" : "239, 68, 68") + ", 0.1)",
                border: `2px solid ${getRiskColor()}`,
                borderRadius: 8,
                display: "flex",
                alignItems: "center",
                gap: 12
              }}>
                <div style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  backgroundColor: getRiskColor()
                }}></div>
                <div style={{ fontSize: "1rem", fontWeight: "700", color: getRiskColor() }}>
                  Risk Level: {getRiskLevel()}
                </div>
                <div style={{ fontSize: "0.9rem", color: "#cbd5e0", marginLeft: "auto" }}>
                  {duration} days • {interestRate}% APR
                </div>
              </div>
            </div>
          )}

          {status && <div style={{
            color: "#f87171",
            marginBottom: 16,
            fontSize: "0.95rem",
            background: "rgba(248, 113, 113, 0.1)",
            padding: "12px",
            borderRadius: "8px",
            border: "1px solid #f87171"
          }}>{status}</div>}

          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
            <button
              onClick={() => setCurrentStep("borrower")}
              style={{
                background: "transparent",
                border: "2px solid #4a5568",
                color: "white",
                padding: "14px 24px",
                borderRadius: "10px",
                fontSize: "1rem",
                fontWeight: "600",
                cursor: "pointer",
                transition: "all 0.2s"
              }}
              onMouseOver={(e) => e.target.style.background = "#4a5568"}
              onMouseOut={(e) => e.target.style.background = "transparent"}
            >
              ← Back to Profile
            </button>
            <button
              onClick={handleLoanNext}
              style={{
                background: "linear-gradient(45deg, #6ee7b7, #10b981)",
                border: "none",
                color: "#04201a",
                padding: "14px 32px",
                borderRadius: "10px",
                fontSize: "1rem",
                fontWeight: "700",
                cursor: "pointer",
                minWidth: "200px",
                transition: "all 0.2s",
                boxShadow: "0 4px 15px rgba(110, 231, 183, 0.3)"
              }}
              onMouseOver={(e) => {
                e.target.style.transform = 'translateY(-2px)';
                e.target.style.boxShadow = '0 6px 20px rgba(110, 231, 183, 0.4)';
              }}
              onMouseOut={(e) => {
                e.target.style.transform = 'translateY(0)';
                e.target.style.boxShadow = '0 4px 15px rgba(110, 231, 183, 0.3)';
              }}
            >
              Continue to Terms →
            </button>
          </div>
        </div>
      </>
    );
  }

  if (currentStep === "confirm") {
    const loanDetails = calculateLoanDetails();

    return (
      <>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <div className="card" style={{
          marginBottom: 12,
          background: '#2d3748',
          padding: '32px',
          borderRadius: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Confirm Loan Request</h3>
          </div>
          <p style={{ color: '#a0aec0', marginBottom: '32px', fontSize: '1rem', lineHeight: '1.6' }}>
            Review your loan details carefully before submitting your request to the blockchain.
          </p>

          <div style={{
            background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
            border: "2px solid #4a5568",
            padding: "24px",
            borderRadius: "12px",
            marginBottom: "24px"
          }}>
            <h4 style={{ margin: "0 0 20px 0", color: "#6ee7b7", fontSize: "1.1rem", fontWeight: "600" }}>
              Loan Details Summary
            </h4>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "20px" }}>
              <div style={{ background: "rgba(255,255,255,0.05)", padding: "16px", borderRadius: "8px" }}>
                <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "8px" }}>💵 Loan Amount</div>
                <div style={{ fontSize: "1.4rem", fontWeight: "700", color: "#6ee7b7" }}>{formatCurrency(amount)}</div>
              </div>
              <div style={{ background: "rgba(255,255,255,0.05)", padding: "16px", borderRadius: "8px" }}>
                <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "8px" }}>📈 Interest Rate</div>
                <div style={{ fontSize: "1.4rem", fontWeight: "700", color: "#fbbf24" }}>{interestRate}% APR</div>
              </div>
              <div style={{ background: "rgba(255,255,255,0.05)", padding: "16px", borderRadius: "8px" }}>
                <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "8px" }}>⏱️ Duration</div>
                <div style={{ fontSize: "1.4rem", fontWeight: "700", color: "#60a5fa" }}>{duration} days</div>
              </div>
            </div>

            <div style={{ background: "rgba(255,255,255,0.05)", padding: "16px", borderRadius: "8px", marginBottom: "16px" }}>
              <div style={{ color: "#a0aec0", fontSize: "0.85rem", marginBottom: "8px" }}>🛡️ Collateral</div>
              <div style={{ fontSize: "1.1rem", fontWeight: "600", color: "white" }}>
                {collateralType === "NONE" ? "None (Unsecured Loan)" : `${collateralType} - ${formatCurrency(collateralAmount)}`}
              </div>
            </div>

            <hr style={{ margin: "20px 0", border: "none", borderTop: "1px solid #4a5568" }} />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                <span style={{ color: "#cbd5e0", fontSize: "0.95rem" }}>Risk Level:</span>
                <strong style={{ color: getRiskColor(), fontSize: "1rem", fontWeight: "700" }}>{getRiskLevel()}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                <span style={{ color: "#cbd5e0", fontSize: "0.95rem" }}>Average cost per day:</span>
                <strong style={{ color: "#60a5fa", fontSize: "1rem", fontWeight: "700" }}>{formatCurrency(loanDetails.dailyPayment)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                <span style={{ color: "#cbd5e0", fontSize: "0.95rem" }}>Total Interest:</span>
                <strong style={{ color: "#f87171", fontSize: "1rem", fontWeight: "700" }}>{formatCurrency(loanDetails.totalInterest)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                <span style={{ color: "#cbd5e0", fontSize: "0.95rem" }}>Total Repayment:</span>
                <strong style={{ color: "#6ee7b7", fontSize: "1rem", fontWeight: "700" }}>{formatCurrency(loanDetails.totalPayment)}</strong>
              </div>
            </div>
          </div>

          <div style={{
            background: "rgba(110, 231, 183, 0.1)",
            border: "2px solid #6ee7b7",
            borderRadius: "12px",
            padding: "20px",
            marginBottom: "24px",
            textAlign: "center"
          }}>
            <div style={{ fontSize: "2.5rem", marginBottom: "12px" }}>🚀</div>
            <div style={{ color: "white", fontSize: "1.1rem", fontWeight: "600", marginBottom: "8px" }}>
              Ready to Submit Your Loan Request?
            </div>
            <div style={{ color: "#a0aec0", fontSize: "0.9rem", lineHeight: "1.5" }}>
              Your request will be recorded on the Internet Computer blockchain and visible to eligible lenders.
            </div>
          </div>

          {status && <div style={{
            color: "#f87171",
            marginBottom: 16,
            fontSize: "0.95rem",
            background: "rgba(248, 113, 113, 0.1)",
            padding: "12px",
            borderRadius: "8px",
            border: "1px solid #f87171",
            textAlign: "center"
          }}>{status}</div>}

          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
            <button
              onClick={() => setCurrentStep("loan")}
              disabled={isLoading}
              style={{
                background: "transparent",
                border: "2px solid #4a5568",
                color: "white",
                padding: "14px 24px",
                borderRadius: "10px",
                fontSize: "1rem",
                fontWeight: "600",
                cursor: isLoading ? "not-allowed" : "pointer",
                opacity: isLoading ? 0.5 : 1,
                transition: "all 0.2s"
              }}
              onMouseOver={(e) => !isLoading && (e.target.style.background = "#4a5568")}
              onMouseOut={(e) => !isLoading && (e.target.style.background = "transparent")}
            >
              ← Back to Edit
            </button>
            <button
              onClick={handleCreateLoanRequest}
              disabled={isLoading}
              style={{
                background: isLoading ? "#4a5568" : "linear-gradient(45deg, #6ee7b7, #10b981)",
                border: "none",
                color: isLoading ? "#a0aec0" : "#04201a",
                padding: "14px 32px",
                borderRadius: "10px",
                fontSize: "1.05rem",
                fontWeight: "700",
                cursor: isLoading ? "not-allowed" : "pointer",
                minWidth: "220px",
                transition: "all 0.2s",
                boxShadow: isLoading ? "none" : "0 4px 15px rgba(110, 231, 183, 0.3)"
              }}
            >
              {isLoading ? "⏳ Creating..." : "🚀 Submit Loan Request"}
            </button>
          </div>
        </div>
      </>
    );
  }

  if (currentStep === "complete") {
    return (
      <>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <div className="card" style={{ marginBottom: 12 }}>
          <h3>✅ Loan Request Created!</h3>
          <div style={{
            textAlign: "center",
            padding: 20,
            backgroundColor: "#10b981",
            color: "white",
            borderRadius: 8,
            marginBottom: 16
          }}>
            <div style={{ fontSize: "2em", marginBottom: 8 }}>🎉</div>
            <div style={{ fontSize: "1.2em", fontWeight: "bold" }}>
              Loan Request #{loanId?.toString()}
            </div>
            <div style={{ fontSize: "0.9em", opacity: 0.9, marginTop: 4 }}>
              Your loan request has been submitted successfully
            </div>
          </div>

          <div className="text-center">
            <p>Lenders can now review and fund your loan request.</p>
            <p>You'll be notified when a lender shows interest!</p>
          </div>
        </div>
      </>
    );
  }

  // Fallback - should not reach here, but just in case
  return (
    <>
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      <div className="card" style={{ marginBottom: 12 }}>
        <h3>⚠️ Error</h3>
        <p>Invalid step: {currentStep}</p>
        <button className="button primary" onClick={() => setCurrentStep("lender")}>
          Start Over
        </button>
      </div>
    </>
  );
}
