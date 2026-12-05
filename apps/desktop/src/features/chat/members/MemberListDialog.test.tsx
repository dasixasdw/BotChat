// @vitest-environment jsdom
import type { MemberOut, PublicUser } from '@robochat/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MemberListDialog } from './MemberListDialog';

afterEach(() => {
  cleanup();
});

const MEMBERS: MemberOut[] = [
  {
    principal_type: 'user',
    principal_id: 'alice',
    role: 'owner',
    last_read_seq: 0,
    joined_at: '2026-01-01T00:00:00Z',
  },
  {
    principal_type: 'user',
    principal_id: 'bob',
    role: 'member',
    last_read_seq: 0,
    joined_at: '2026-01-01T00:00:00Z',
  },
  {
    principal_type: 'user',
    principal_id: 'carol',
    role: 'admin',
    last_read_seq: 0,
    joined_at: '2026-01-01T00:00:00Z',
  },
];

const PROFILES: PublicUser[] = [
  { id: 'alice', display_name: 'Alice', avatar_url: null },
  { id: 'bob', display_name: 'Bob', avatar_url: null },
  { id: 'carol', display_name: 'Carol', avatar_url: null },
] as PublicUser[];

function setup(myRole: string, overrides: Record<string, unknown> = {}, currentUserId = 'bob') {
  const listMembers = vi.fn().mockResolvedValue(MEMBERS);
  const getUsersBatch = vi.fn().mockResolvedValue(PROFILES);
  const removeMember = vi.fn().mockResolvedValue(undefined);
  const updateMemberRole = vi.fn().mockResolvedValue({ ...MEMBERS[1], role: 'admin' });
  render(
    <MemberListDialog
      conversationId="c1"
      currentUserId={currentUserId}
      myRole={myRole}
      title="测试群"
      announcement="今晚八点答辩"
      onClose={() => undefined}
      listMembers={listMembers}
      getUsersBatch={getUsersBatch}
      removeMember={removeMember}
      updateMemberRole={updateMemberRole}
      {...overrides}
    />,
  );
  return { listMembers, getUsersBatch, removeMember, updateMemberRole };
}

describe('MemberListDialog：成员管理 + 权限门控', () => {
  it('展示成员、角色与群公告', async () => {
    setup('owner', {}, 'alice');
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByText('Carol')).toBeTruthy();
    expect(screen.getByText('群主')).toBeTruthy();
    expect(screen.getByText('管理员')).toBeTruthy();
    expect(screen.getByText('今晚八点答辩')).toBeTruthy();
  });

  it('普通成员看不到邀请/移除/角色按钮，只能退出', async () => {
    setup('member');
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());
    expect(screen.queryByText('邀请成员')).toBeNull();
    expect(screen.queryByText('移除')).toBeNull();
    expect(screen.queryByText('设为管理员')).toBeNull();
    expect(screen.getByText('退出群聊')).toBeTruthy();
  });

  it('管理员可以邀请与移除，但不能调整角色', async () => {
    setup('admin', {}, 'carol');
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());
    expect(screen.getByText('邀请成员')).toBeTruthy();
    expect(screen.getAllByText('移除').length).toBe(1); // 只能移除普通成员 bob（自己）？—— 排除自己后为 0
    expect(screen.queryByText('设为管理员')).toBeNull();
  });

  it('群主可以调整角色与移除成员，且没有退出按钮', async () => {
    const { updateMemberRole, removeMember } = setup('owner', {}, 'alice');
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());

    expect(screen.queryByText('退出群聊')).toBeNull();
    // bob 与 carol 各有一个"移除"；群主（自己 alice）不能被移除
    const removals = screen.getAllByText('移除');
    expect(removals.length).toBeGreaterThan(0);

    const promoteButtons = screen.getAllByText('设为管理员');
    fireEvent.click(promoteButtons[0] as HTMLElement);
    await waitFor(() => expect(updateMemberRole).toHaveBeenCalled());
    const roleCall = updateMemberRole.mock.calls[0] as unknown as [string, string, string];
    expect(roleCall[0]).toBe('c1');
    expect(roleCall[2]).toBe('admin');

    fireEvent.click(removals[0] as HTMLElement);
    await waitFor(() => expect(removeMember).toHaveBeenCalled());
    const removeCall = removeMember.mock.calls[0] as unknown as [string, string];
    expect(removeCall[0]).toBe('c1');
  });

  it('成员加载失败时可以重试', async () => {
    const listMembers = vi.fn().mockRejectedValueOnce(new Error('网络错误')).mockResolvedValue(MEMBERS);
    setup('owner', { listMembers });
    await waitFor(() => expect(screen.getByText(/网络错误/)).toBeTruthy());
    fireEvent.click(screen.getByText('重试'));
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());
    expect(listMembers).toHaveBeenCalledTimes(2);
  });

  it('群主可以打开群资料弹窗并保存（M3-GROUP-C5）', async () => {
    const updateConversation = vi.fn().mockResolvedValue({
      ...MEMBERS,
      id: 'c1',
      title: '新群名',
      announcement: '新公告',
    });
    setup('owner', { updateConversation }, 'alice');
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());

    fireEvent.click(screen.getByText('群资料'));
    await waitFor(() => expect(screen.getByLabelText('群名称')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('群名称'), { target: { value: '新群名' } });
    fireEvent.change(screen.getByLabelText('群公告'), { target: { value: '新公告' } });
    fireEvent.click(screen.getAllByText('保存')[0] as HTMLElement);

    await waitFor(() =>
      expect(updateConversation).toHaveBeenCalledWith('c1', {
        title: '新群名',
        announcement: '新公告',
        avatar_url: null,
      }),
    );
    await waitFor(() => expect(screen.getByText('新群名')).toBeTruthy());
  });

  it('普通成员看不到群资料入口', async () => {
    setup('member');
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());
    expect(screen.queryByText('群资料')).toBeNull();
  });

  it('主动退群后通知父组件退出会话，且不再刷新成员列表（M3-GROUP-C6）', async () => {
    const onLeft = vi.fn();
    const { removeMember, listMembers } = setup('member', { onLeft }, 'bob');
    await waitFor(() => expect(screen.getByText('Alice')).toBeTruthy());

    fireEvent.click(screen.getByText('退出群聊'));

    await waitFor(() => expect(removeMember).toHaveBeenCalledWith('c1', 'bob'));
    await waitFor(() => expect(onLeft).toHaveBeenCalled());
    expect(listMembers).toHaveBeenCalledTimes(1);
  });
});
