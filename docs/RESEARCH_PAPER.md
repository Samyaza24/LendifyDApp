# Decentralized Loan DApp on Internet Computer: Design, Implementation, and Evaluation

Submitted by:
Your Name
BSCS - 3A

Submitted to:
Professor Name
Project Management Professor

November 2025

## INTRODUCTION
Decentralized finance (DeFi) continues to reshape consumer lending by reducing intermediaries, enabling transparent terms, and cryptographically secured identities. This project documents the design and implementation of a decentralized Loan DApp deployed on the Internet Computer (IC), featuring borrower-lender matching, targeted loan requests, off-chain repayment logging with on-chain event history, and robust identity via Internet Identity (II). The DApp leverages candid interfaces, Motoko smart contracts, and a React/Vite frontend. We focus on privacy-preserving data handling, event-sourced histories, and UX flows that emphasize actionable items for lenders while safeguarding borrower information.

The research covers architecture, workflows (funding, activation, repayment), and the evolution from face-to-face/off-chain settlement to token escrow plans. It evaluates system reliability, usability, and data protection practices and proposes medium-term on-chain settlement via ICRC‑1 tokens.

## BACKGROUND OF THE STUDY
DeFi lending protocols demonstrate peer-to-peer credit flows with transparent smart contracts and programmable collateral (Xu et al., 2023). Identity remains critical; the Internet Identity system provides pseudonymous yet secure authentication via WebAuthn, isolating app contexts and reducing tracking risks (DFINITY Foundation, 2023). Event-sourced designs bolster auditability, a known best practice for financial systems (Fowler, 2021). For consumer credit UX, privacy expectations require minimizing sensitive personal information and using masked displays for optional fields (European Union Agency for Cybersecurity, 2022).

On Internet Computer, Motoko offers memory safety and native candid interfaces, while ICRC-1 tokens standardize fungible asset handling for escrow-like flows (ICRC Working Group, 2024). This study situates the app in this ecosystem, examining how borrower-lender interactions, repayment logging, and dispute resolution can be implemented with strong privacy defaults and clear status transitions.

## STATEMENT OF THE PROBLEM
We address the following challenges:
1. Loan lifecycle consistency: Ensure activation, repayment, and default transitions are reflected in user statistics and UI categories.
2. Privacy-preserving profile data: Remove or mask sensitive fields while maintaining lender decision quality.
3. Repayment verification UX: Distinguish logged vs confirmed repayments without confusing duplicate events.
4. Scalability to on-chain settlement: Design an upgrade path to token escrow while retaining current off-chain flow.

## PROJECT OBJECTIVES
General Objective: Build and evaluate a privacy-aware Loan DApp on IC with reliable lifecycle transitions and auditable event history.

Specific Objectives:
- Implement targeted loan requests, funding, and activation via signatures.
- Log repayments off-chain with evidence; confirm/reject/dispute flows with audited events.
- Distinguish repayment log vs confirmation in both backend event kinds and frontend history.
- Keep borrower statistics (active/completed/defaulted) in sync with status changes.
- Prepare feature-flag path for ICRC‑1 token escrow.

## SIGNIFICANCE OF THE STUDY
- For DeFi builders: Demonstrates an event-sourced lending UX and IC-native identity integration.
- For privacy advocates: Shows minimizing sensitive data via masking and limited retention.
- For academics: Provides a case study in maintaining consistency between smart-contract states, derived stats, and UI views.

## PROJECT CHARTER
Title: Decentralized Loan DApp on Internet Computer
Description: A borrower-lender matching and repayment logging platform using Motoko canisters and a React frontend with Internet Identity authentication.
Scope:
- Backend: Motoko canisters for loans, repayments, notifications, and user accounts.
- Frontend: React/Vite with candid bindings; card-style authentication UI.
- Identity: Internet Identity; future: ICRC‑1 escrow.
Constraints: Privacy-first; minimal sensitive data; local dev with dfx.
Deliverables: Working DApp, documentation, and evaluation.

## PROJECT ORGANIZATION AND STAKEHOLDER
Roles: Product lead, Motoko engineer, frontend engineer, QA/tester.
Stakeholders: Borrowers, lenders, developers, auditors; future token holders.

## PROJECT SCHEDULE (SUMMARY)
- Week 1–2: Architecture + types
- Week 3–4: Loan requests + funding
- Week 5–6: Repayment logging + confirmation flows
- Week 7: Stats alignment + UI polish
- Week 8: Testing + documentation

## PROGRAM OF EXPENDITURE (ESTIMATE)
- Development tools (dfx, Node, Vite): 0
- Testing devices/network: minimal
- Contingency: PHP 1,000

## SYSTEM OVERVIEW AND FEATURES (PROCESS FLOW)
1. Borrower creates targeted loan request.
2. Lender funds; both sign → status ACTIVE.
3. Borrower logs repayment with evidence; lender confirms/rejects/disputes.
4. Confirmed totals update `totalRepaid`; when reaching owed amount → status COMPLETED.
5. Event history shows CREATED/FUNDED/ACTIVATED/REPAYMENT/REPAYMENT_CONFIRMED, etc.

## SYSTEM PROJECT (SCREENSHOTS SUMMARY)
- Loan list & detail views
- Repayment logger & review panel
- Event history with repayment details
- Profile statistics (active/completed/defaulted)
- Card-style authentication UI

## PROJECT RESULT AND EVALUATION
Results:
- Fixed visibility of targeted loan requests by correct Principal handling.
- Distinct event kinds for `REPAYMENT_CONFIRMED`, `REPAYMENT_REJECTED`, `REPAYMENT_DISPUTED` avoid history duplication.
- Synced `activeLoans` and borrower statistics on activation, completion, and default transitions.
- Card-style authentication UI improves layout.

Evaluation:
- Consistency: Stats now match loan lifecycle after recompute hooks.
- Privacy: Masked optional sensitive fields; minimized footprint.
- Usability: Event history clarity improved; pending-only reviews reduce cognitive load.
- Future work: Token escrow prototype via ICRC‑1; automated tests for stats recompute.

## CONCLUSION
A privacy-aware DeFi Loan DApp on IC can deliver consistent lifecycle handling and auditable histories using event-sourced patterns and Internet Identity. By distinguishing repayment logs vs confirmations and recomputing borrower stats at state transitions, the system achieves reliable UI/UX alignment. The IC ecosystem and ICRC standards provide a viable path to on-chain settlement.

## RECOMMENDATIONS
- Add unit/integration tests around lifecycle transitions and stats recompute.
- Implement ICRC‑1 escrow behind a feature flag.
- Continue privacy audits; avoid storing full bank details.
- Enhance analytics for on-time payment ratio and dispute metrics.

## REFERENCES
- DFINITY Foundation. (2023). Internet Identity Architecture. https://internetcomputer.org/docs/current/references/ii
- European Union Agency for Cybersecurity (ENISA). (2022). Data Protection Engineering. https://www.enisa.europa.eu/publications
- Fowler, M. (2021). Event Sourcing. https://martinfowler.com/eaaDev/EventSourcing.html
- ICRC Working Group. (2024). ICRC‑1 Token Standard. https://github.com/dfinity/ICRC-1
- Xu, J., Paruch, S., & others. (2023). DeFi lending and risk. ACM Queue. https://queue.acm.org/detail.cfm?id=3614009
- DFINITY. (2024). Motoko and Candid. https://internetcomputer.org/docs/current/motoko/

## APPENDICES
- Researcher Profile
- Screenshots and UI mocks
