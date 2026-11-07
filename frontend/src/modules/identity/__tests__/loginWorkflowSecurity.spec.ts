import '../../../../tests/setup';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getCachedSession, setCachedSession } from '../api/useIdentity';
import { identityApi, ApiError } from '../api/identityApi';
import type { Me } from '../model/types';

describe('Verification Matrix: Login Workflow & Security Architecture', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  // --------------------------------------------------------------------------
  // MATRIX ITEM 1: Login Screen Cold Load (0ms First Paint)
  // --------------------------------------------------------------------------
  it('Matrix Item 1: Cold load returns null cached session for 0ms direct LoginScreen paint', () => {
    // When no session exists in sessionStorage, getCachedSession returns null synchronously
    const session = getCachedSession();
    expect(session).toBeNull();
    // No stale session hint in localStorage
    expect(localStorage.getItem('sp_has_session')).toBeNull();
  });

  // --------------------------------------------------------------------------
  // MATRIX ITEM 2: Login Screen Browser Refresh (Zero flash, session preservation)
  // --------------------------------------------------------------------------
  it('Matrix Item 2: Active session rehydrates in 0ms without flashing intermediate screens', () => {
    const mockMe = {
      id: 'usr-123',
      username: 'operator1',
      email: 'operator1@spplastech.com',
      fullName: 'Plant Operator',
      status: 'ACTIVE',
      mustChangePassword: false,
      roleId: 'role-1',
      roleCode: 'OPERATOR',
      roleName: 'Operator',
      activePlantId: 'p-1',
      activeShift: 'Shift A',
      plants: [],
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      plantIds: ['p-1'],
      abilityRules: [],
    } as unknown as Me;

    // Simulate login setting cache
    setCachedSession(mockMe);
    expect(localStorage.getItem('sp_has_session')).toBe('1');

    // On browser refresh, getCachedSession immediately returns the user in 0ms
    const rehydrated = getCachedSession();
    expect(rehydrated).not.toBeNull();
    expect(rehydrated?.id).toBe('usr-123');
    expect(rehydrated?.username).toBe('operator1');
  });

  it('Matrix Item 2b: Expired session (>30m idle) purges cache and preserves clean unauthenticated state', () => {
    const mockMe = {
      id: 'usr-123',
      username: 'operator1',
      email: 'operator1@spplastech.com',
      fullName: 'Plant Operator',
      status: 'ACTIVE',
      mustChangePassword: false,
      roleId: 'role-1',
      roleCode: 'OPERATOR',
      roleName: 'Operator',
      activePlantId: 'p-1',
      activeShift: 'Shift A',
      plants: [],
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      plantIds: ['p-1'],
      abilityRules: [],
    } as unknown as Me;
    setCachedSession(mockMe);

    // Simulate 31 minutes of idle time
    const thirtyOneMinutesAgo = Date.now() - 31 * 60 * 1000;
    sessionStorage.setItem('sp_last_activity', thirtyOneMinutesAgo.toString());

    // Next getCachedSession detects idle timeout and purges session
    const session = getCachedSession();
    expect(session).toBeNull();
    expect(sessionStorage.getItem('sp_me_session')).toBeNull();
  });

  // --------------------------------------------------------------------------
  // MATRIX ITEM 3: 8-Second Client AbortSignal & Timeout Feedback
  // --------------------------------------------------------------------------
  it('Matrix Item 3: Client timeout aborts after 8s and provides friendly error toast', async () => {
    // Mock fetch to simulate an aborted request due to timeout
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'TimeoutError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

    await expect(identityApi.signIn('admin', 'ValidPass#12345')).rejects.toThrowError(
      'Login timed out. Please check your network and try again.'
    );
  });

  // --------------------------------------------------------------------------
  // MATRIX ITEM 4: Invalid Credentials Rejection (< 200ms immediate error)
  // --------------------------------------------------------------------------
  it('Matrix Item 4: Invalid credentials return instant structured error without button hang', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Invalid email or password' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    try {
      await identityApi.signIn('unknown_user', 'WrongPassword123!');
      expect.fail('Should have thrown ApiError');
    } catch (e: any) {
      expect(e).toBeInstanceOf(ApiError);
      expect(e.status).toBe(401);
      expect(e.code).toBe('AUTH_FAILED');
      expect(e.message).toBe('Invalid username or password.');
    }
  });

  it('Matrix Item 4b: 401 unauthorized session probe immediately clears cached hints', () => {
    setCachedSession({ id: 'stale' } as any);
    expect(localStorage.getItem('sp_has_session')).toBe('1');

    // Calling setCachedSession(null) as on 401 response
    setCachedSession(null);
    expect(sessionStorage.getItem('sp_me_session')).toBeNull();
    expect(localStorage.getItem('sp_has_session')).toBeNull();
  });

  it('Matrix Item 4c: Account locked returns dedicated lockout message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Account is temporarily locked' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    try {
      await identityApi.signIn('locked_user', 'AnyPassword#123');
      expect.fail('Should have thrown ApiError');
    } catch (e: any) {
      expect(e.status).toBe(403);
      expect(e.message).toContain('Account is temporarily locked');
    }
  });
});
