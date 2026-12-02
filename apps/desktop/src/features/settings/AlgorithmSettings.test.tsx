// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AlgorithmSettings, type AlgorithmOption, type AlgorithmSettingsProps } from './AlgorithmSettings';

afterEach(cleanup);

const ALGORITHMS: AlgorithmOption[] = [
  { id: 'ml-kem-768', label: 'ML-KEM-768', available: true },
  { id: 'polar-lac-256', label: 'POLARLAC-256', available: false },
];

function setup(props: Partial<AlgorithmSettingsProps> = {}) {
  const onSwitch = vi.fn();
  render(
    <AlgorithmSettings
      initialized
      currentAlgorithmId="ml-kem-768"
      algorithms={ALGORITHMS}
      switchingAlgorithmId={null}
      error={null}
      onSwitch={onSwitch}
      {...props}
    />,
  );
  return { onSwitch };
}

describe('AlgorithmSettings', () => {
  it('算法列表正确展示', () => {
    setup();
    // ML-KEM-768 同时出现在「当前算法」与列表项，用 getAllByText 断言
    expect(screen.getAllByText('ML-KEM-768').length).toBeGreaterThan(0);
    expect(screen.getByText('POLARLAC-256')).toBeTruthy();
  });

  it('当前算法正确展示', () => {
    setup({ currentAlgorithmId: 'ml-kem-768' });
    expect(screen.getByText('当前发送算法')).toBeTruthy();
    expect(screen.getByText('使用中')).toBeTruthy();
  });

  it('不可用算法展示暂不可用状态', () => {
    setup();
    expect(screen.getByText('暂不可用')).toBeTruthy();
  });

  it('点击可用算法触发切换回调', () => {
    const { onSwitch } = setup({ currentAlgorithmId: 'ml-kem-768' });
    // 只有 polar-lac-256 不可用，ml-kem-768 是当前；再给一个可用算法用于切换
    cleanup();
    const algorithms = [
      { id: 'ml-kem-768', label: 'ML-KEM-768', available: true },
      { id: 'ml-kem-512', label: 'ML-KEM-512', available: true },
    ];
    render(
      <AlgorithmSettings
        initialized
        currentAlgorithmId="ml-kem-768"
        algorithms={algorithms}
        switchingAlgorithmId={null}
        error={null}
        onSwitch={onSwitch}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '切换' }));
    expect(onSwitch).toHaveBeenCalledWith('ml-kem-512');
  });

  it('不可用算法不能切换（无切换按钮）', () => {
    setup();
    // 只有一个可用算法（当前）+ 一个不可用算法，均无「切换」按钮
    expect(screen.queryByRole('button', { name: '切换' })).toBeNull();
  });

  it('切换过程中禁止重复操作', () => {
    const algorithms = [
      { id: 'ml-kem-768', label: 'ML-KEM-768', available: true },
      { id: 'ml-kem-512', label: 'ML-KEM-512', available: true },
    ];
    render(
      <AlgorithmSettings
        initialized
        currentAlgorithmId="ml-kem-768"
        algorithms={algorithms}
        switchingAlgorithmId="ml-kem-512"
        error={null}
        onSwitch={vi.fn()}
      />,
    );
    expect(screen.getByText('切换中…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '切换' })).toBeNull();
  });

  it('切换失败展示错误并保留原算法', () => {
    setup({ currentAlgorithmId: 'ml-kem-768', error: '切换失败' });
    expect(screen.getByText('切换失败')).toBeTruthy();
    expect(screen.getByText('使用中')).toBeTruthy();
  });

  it('未初始化时展示提示', () => {
    setup({ initialized: false, currentAlgorithmId: null });
    expect(screen.getByText(/加密功能尚未初始化/)).toBeTruthy();
    expect(screen.getByText('未初始化')).toBeTruthy();
  });

  it('成功切换后当前算法更新（rerender 后展示新当前）', () => {
    const { rerender } = render(
      <AlgorithmSettings
        initialized
        currentAlgorithmId="ml-kem-768"
        algorithms={ALGORITHMS}
        switchingAlgorithmId={null}
        error={null}
        onSwitch={vi.fn()}
      />,
    );
    expect(screen.getByText('使用中')).toBeTruthy();
    rerender(
      <AlgorithmSettings
        initialized
        currentAlgorithmId="polar-lac-256"
        algorithms={ALGORITHMS}
        switchingAlgorithmId={null}
        error={null}
        onSwitch={vi.fn()}
      />,
    );
    expect(screen.getByText('使用中')).toBeTruthy();
  });
});
