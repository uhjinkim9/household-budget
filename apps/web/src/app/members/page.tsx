'use client';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Sidebar } from '@/components/layout/Sidebar';
import { MemberProfileModal } from '@/components/members/MemberProfileModal';
import { api } from '@/lib/api';
import { workspaceSettingsApi, type WorkspaceMember } from '@/lib/workspace-settings-api';
import s from './page.module.scss';

const roleLabel = { OWNER: '가계 관리자', MEMBER: '구성원', VIEWER: '조회자' };

export default function MembersPage() {
  const [selected, setSelected] = useState<WorkspaceMember | null>(null);
  const { data: workspace, isLoading: workspaceLoading } = useQuery({
    queryKey: ['active-workspace'],
    queryFn: api.getOrCreateWorkspace,
  });
  const canView = Boolean(workspace && workspace.role !== 'VIEWER');
  const { data: memberList, isLoading, isError } = useQuery({
    queryKey: ['workspace-members', workspace?.id],
    queryFn: () => workspaceSettingsApi.members(workspace!.id),
    enabled: canView,
  });
  const members = useMemo(
    () =>
      [...(memberList ?? [])].sort((a, b) =>
        a.role === 'OWNER' ? -1 : b.role === 'OWNER' ? 1 : new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime(),
      ),
    [memberList],
  );
  return (
    <div className={s.shell}>
      <Sidebar />
      <main>
        <header className="page-heading">
          <div>
            <p>함께 관리하는 사람들</p>
            <h1>가계 구성원</h1>
            <span>{workspace?.name}에 참여 중인 구성원을 확인하세요.</span>
          </div>
          <strong>{members.length}명</strong>
        </header>
        {workspaceLoading || (canView && isLoading) ? (
          <section className={s.empty}>구성원을 불러오고 있어요…</section>
        ) : !canView ? (
          <section className={s.empty}>구성원 목록은 가계 관리자와 편집 권한이 있는 구성원만 볼 수 있어요.</section>
        ) : isError ? (
          <section className={s.empty}>구성원 목록을 불러오지 못했어요.</section>
        ) : members.length === 0 ? (
          <section className={s.empty}>참여 중인 구성원이 없습니다.</section>
        ) : (
          <section className={s.list}>
            {members.map((member, index) => (
              <article key={member.id} className={member.role === 'OWNER' ? s.owner : ''} onClick={() => setSelected(member)}>
                <span className={s.number}>{index + 1}</span>
                <div className={s.avatar}>{member.profileImageUrl ? <img src={member.profileImageUrl} alt="" /> : <i>{member.name.slice(0, 1)}</i>}</div>
                <div className={s.info}>
                  <b>{member.name}</b>
                  <small>{member.email}</small>
                </div>
                <span className={s.role}>{roleLabel[member.role]}</span>
                <time>{new Date(member.joinedAt).toLocaleDateString('ko-KR')} 참여</time>
                <span className={s.arrow}>›</span>
              </article>
            ))}
          </section>
        )}
        <MemberProfileModal member={selected} onClose={() => setSelected(null)} />
      </main>
    </div>
  );
}
