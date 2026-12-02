// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Composer, type ComposerProps } from './Composer';

afterEach(cleanup);

function setup(props: Partial<ComposerProps> = {}) {
  const onChange = vi.fn();
  const onSend = vi.fn();
  render(<Composer value="" onChange={onChange} onSend={onSend} {...props} />);
  const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
  const button = screen.getByRole('button', { name: '发送' }) as HTMLButtonElement;
  return { onChange, onSend, textarea, button };
}

describe('Composer', () => {
  it('正常输入时调用 onChange', () => {
    const { onChange, textarea } = setup();
    fireEvent.change(textarea, { target: { value: 'hello' } });
    expect(onChange).toHaveBeenCalledWith('hello');
  });

  it('点击发送按钮发送并 trim 内容', () => {
    const { onSend, button } = setup({ value: '  你好  ' });
    fireEvent.click(button);
    expect(onSend).toHaveBeenCalledWith('你好');
  });

  it('Enter 发送', () => {
    const { onSend, textarea } = setup({ value: '你好' });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('你好');
  });

  it('Shift+Enter 换行不发送', () => {
    const { onSend, textarea } = setup({ value: '你好' });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
  });

  it('空字符串与纯空白不发送', () => {
    const { onSend, button } = setup({ value: '   ' });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('disabled 时输入框与按钮禁用且不触发 onSend', () => {
    const { onSend, textarea, button } = setup({ value: '你好', disabled: true });
    expect(textarea.disabled).toBe(true);
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('达到 maxLength 后禁止继续输入', () => {
    const { onChange, textarea } = setup({ value: 'abc', maxLength: 3 });
    fireEvent.change(textarea, { target: { value: 'abcd' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('显示当前字数', () => {
    setup({ value: 'ab', maxLength: 10 });
    expect(screen.getByText('2 / 10')).toBeTruthy();
  });

  it('中文输入法 composition 期间 Enter 不发送', () => {
    const { onSend, textarea } = setup({ value: '你好' });
    fireEvent.compositionStart(textarea);
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();
  });

  it('composition 结束后 Enter 可以发送', () => {
    const { onSend, textarea } = setup({ value: '你好' });
    fireEvent.compositionStart(textarea);
    fireEvent.compositionEnd(textarea);
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('你好');
  });
});
