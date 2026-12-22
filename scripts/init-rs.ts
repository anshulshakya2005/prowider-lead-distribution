import mongoose from 'mongoose';

async function initReplicaSet() {
  const conn = await mongoose.connect('mongodb://127.0.0.1:27017/admin?directConnection=true', {
    serverSelectionTimeoutMS: 10000,
  });

  try {
    const admin = conn.connection.db!.admin();
    try {
      const res = await admin.command({
        replSetInitiate: {
          _id: 'rs0',
          members: [{ _id: 0, host: '127.0.0.1:27017' }],
        },
      });
      console.log('Replica set initiated:', JSON.stringify(res));
    } catch (err) {
      const e = err as { code?: number; message?: string };
      if (e.code === 23 || e.message?.includes('already initialized')) {
        console.log('Replica set rs0 already initialized.');
      } else {
        throw err;
      }
    }

    // Wait up to 15s until primary
    for (let i = 0; i < 30; i++) {
      const hello = await admin.command({ hello: 1 });
      if (hello.isWritablePrimary) {
        console.log('PRIMARY ready:', hello.setName, hello.me);
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  } finally {
    await mongoose.disconnect();
  }
}

initReplicaSet().catch((err) => {
  console.error('Failed to initiate replica set:', err);
  process.exit(1);
});
