create table if not exists shared_circle_invitations (
  circle_id text not null references shared_circles(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  invited_at text not null,
  primary key(circle_id, user_id)
);
create index if not exists shared_circle_invitations_user_idx on shared_circle_invitations(user_id);
