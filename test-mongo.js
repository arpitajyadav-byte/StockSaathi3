import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config({ path: 'database.env' });

const username = encodeURIComponent(process.env.MONGODB_USERNAME);
const password = encodeURIComponent(process.env.MONGODB_PASSWORD);
const hosts = [
  'ac-dv1zlyq-shard-00-00.yrpwde2.mongodb.net',
  'ac-dv1zlyq-shard-00-01.yrpwde2.mongodb.net',
  'ac-dv1zlyq-shard-00-02.yrpwde2.mongodb.net'
];

for (const host of hosts) {
  const params = new URLSearchParams({ tls: 'true', directConnection: 'true', authSource: 'admin' });
  const uri = `mongodb://${username}:${password}@${host}:27017/?${params.toString()}`;
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, dbName: 'stocksaathi' });
    await mongoose.connection.db.admin().ping();
    const state = await mongoose.connection.db.command({ hello: 1 });
    console.log(`${host}: isWritablePrimary=${state.isWritablePrimary}`);
    await mongoose.disconnect();
  } catch (error) {
    console.log(`${host}: ${error.message}`);
  }
}
