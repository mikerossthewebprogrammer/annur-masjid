# Execution Plan: Family Accounting Connections

## Overview
- **Objective**: Make the ৳40 family-level contribution rule consistent across family setup, expected dues, payments, dashboard totals, and the transaction ledger.
- **Complexity**: Moderate
- **Total Steps**: 4
- **Execution Mode**: Manual because the data flow is sequential and this workspace does not permit sub-agent delegation.
- **Created**: 2026-07-10

## Progress

### Step 1: Confirm the accounting contract
- [x] **Status**: Completed
- **Skill**: `ce-debug` - Trace the deployed data and existing family/payment/ledger flow.
- **Action**: Confirm whether contributions are charged per family or per member and identify the missing connections.
- **Outputs**: Family-level fee contract confirmed; member count must not affect expected dues.
- **Dependencies**: None

### Step 2: Add regression coverage
- [x] **Status**: Completed
- **Skill**: `ce-debug` - Test-first coverage for the confirmed behavior and date edge case.
- **Action**: Add tests proving multiple members still produce one family charge, a payment creates one linked ledger transaction, and the first due date cannot precede the plan start.
- **Outputs**: Focused failing regression tests.
- **Notes**: Added coverage for one ৳40 charge across three active members, linked ledger creation, income separation, and first due dates.
- **Dependencies**: Step 1

### Step 3: Connect and clarify the accounting flow
- [x] **Status**: Completed
- **Skill**: `ce-debug` - Apply the minimal root-cause fix across backend and UI.
- **Action**: Default new family fees to ৳40, correct date calculation, expose family-fee cash separately from other income, and label linked transactions clearly.
- **Outputs**: Updated accounting API and admin dashboard.
- **Notes**: Added the ৳40 default, source-aware dashboard totals and ledger filters, linked CSV fields, and Bengali family-contribution labels.
- **Dependencies**: Step 2

### Step 4: Verify end to end
- [x] **Status**: Completed
- **Skill**: `ce-debug` - Re-run regression, integration, build, and browser checks.
- **Action**: Verify a multi-member family is charged once and its payment appears in the ledger and dashboard totals.
- **Outputs**: Passing tests, build, and browser QA.
- **Notes**: Production build passed, all 12 server tests passed, browser QA confirmed the ৳40 default and source filter, and no application errors were logged.
- **Dependencies**: Step 3

## Completion Summary
- [x] All steps completed
- [x] Quality review passed
- [x] Final deliverables confirmed
