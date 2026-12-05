import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LoginPage } from './LoginPage';
import { useAuthStore } from '../../features/auth/store';

afterEach(() => cleanup());

describe('LoginPage', () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.getState().clear();
  });

  it('渲染登录表单的基础元素', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'RoboChat' })).toBeInTheDocument();
    expect(screen.getByText('用户名')).toBeInTheDocument();
    expect(screen.getByText('密码')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /登录/ })).toBeInTheDocument();
    expect(screen.getByText(/没有账号/)).toBeInTheDocument();
  });

  it('登录失效时显示提示并清除标记', () => {
    useAuthStore.getState().markSessionExpired();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.getByText('登录已失效，请重新登录')).toBeInTheDocument();
    expect(useAuthStore.getState().sessionExpired).toBe(false);
  });

  it('主动退出登录（clear）不显示登录失效提示', () => {
    useAuthStore.getState().clear();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.queryByText('登录已失效，请重新登录')).toBeNull();
  });

  it('提示显示后重新挂载登录页不会再次显示', () => {
    useAuthStore.getState().markSessionExpired();
    const first = render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.getByText('登录已失效，请重新登录')).toBeInTheDocument();

    first.unmount();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.queryByText('登录已失效，请重新登录')).toBeNull();
  });
});
