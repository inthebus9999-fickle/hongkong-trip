// Call only for a new post after local persistence and explicit shared-album sign-in.
// Supabase JS v2 client configured with the public project key and user session.
export async function publishPost(client, post) {
  const {data, error} = await client.auth.getUser();
  if (error || !data?.user?.id) throw new Error('로그인을 확인해 주세요.');
  const uid = data.user.id;
  const membership = await client.from('hk_members').select('user_id').eq('user_id',uid).single();
  if (membership.error || membership.data?.user_id !== uid) throw new Error('초대된 작가만 게시할 수 있어요.');
  const files = [post.pic, ...(post.extra || [])];
  if (!files.every(f => f instanceof Blob && f.size && f.type.startsWith('image/'))) throw new Error('사진을 확인해 주세요.');
  const taken_at = new Date(post.day+'T'+post.clock+':00+08:00').toISOString();
  const bucket = client.storage.from('hk-trip-private');
  const keys = [];
  try {
    for (const file of files) {
      const key = uid+'/'+post.id+'/'+crypto.randomUUID();
      const upload = await bucket.upload(key,file,{contentType:file.type,upsert:false});
      if (upload.error) throw upload.error;
      keys.push(key);
    }
    const result = await client.from('hk_posts').insert({
      id:post.id, author_id:uid, display_name:post.who, place:post.place,
      category:post.category, taken_at, title:post.title, note:post.note, photo_keys:keys
    });
    if (result.error) throw result.error;
    return post.id;
  } catch (err) {
    // Only unreferenced staging objects may be removed by the storage policy.
    if (keys.length) { try { await bucket.remove(keys); } catch {} }
    throw err;
  }
}
