import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

// ---------- Logging helpers ----------
const log = (...args) => console.log('[StockSaathi]', ...args);
const logError = (...args) => console.error('[StockSaathi ERROR]', ...args);

// Gives a plain-English hint for the most common MongoDB problems
function explainError(error) {
  const msg = (error?.message || '').toLowerCase();
  const name = error?.name || '';

  if (msg.includes('mongodb_uri is missing'))
    return 'HINT: MONGODB_URI env variable is not set on Vercel. Add it in Settings > Environment Variables and redeploy.';
  if (name === 'MongoServerSelectionError' || msg.includes('could not connect to any servers') || msg.includes('ip that isn'))
    return 'HINT: Atlas is blocking the connection. Go to Atlas > Network Access and add 0.0.0.0/0, then wait until it shows Active.';
  if (msg.includes('authentication failed') || msg.includes('bad auth'))
    return 'HINT: Wrong database username or password in MONGODB_URI. Check the Atlas Database Access user, and URL-encode special characters in the password.';
  if (msg.includes('enotfound') || msg.includes('querysrv') || msg.includes('invalid scheme') || msg.includes('invalid connection string'))
    return 'HINT: The connection string looks wrong. It should look like mongodb+srv://user:password@cluster.xxxx.mongodb.net/ (no quotes, no spaces).';
  if (msg.includes('transaction numbers are only allowed') || msg.includes('replica set'))
    return 'HINT: Transactions need a replica set. Atlas supports this, so make sure you are using an Atlas connection string.';
  if (msg.includes('buffering timed out'))
    return 'HINT: The database was not connected when the query ran. Check the connection logs above this error.';
  if (name === 'CastError')
    return 'HINT: An invalid ID was sent in the request.';
  if (name === 'ValidationError')
    return 'HINT: Data failed schema validation (a required field is missing or a value is out of range).';
  return null;
}

function logDetailedError(context, error) {
  logError(`${context}`);
  logError('  name   :', error?.name);
  logError('  message:', error?.message);
  if (error?.code) logError('  code   :', error.code);
  const hint = explainError(error);
  if (hint) logError(' ', hint);
}

// Connection event logs
mongoose.connection.on('connected', () => log('MongoDB connection established'));
mongoose.connection.on('disconnected', () => logError('MongoDB disconnected'));
mongoose.connection.on('error', (err) => logDetailedError('MongoDB connection error event', err));

// ---------- Schemas ----------
const productSchema = new mongoose.Schema({
  name: { type: String, required: true },
  category: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 0 }
}, { timestamps: true });

const saleSchema = new mongoose.Schema({
  productId: { type: String, required: true },
  productName: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1 },
  price: { type: Number, required: true, min: 0 },
  total: { type: Number, required: true, min: 0 },
  date: { type: Date, default: Date.now }
});

const jsonOptions = {
  virtuals: true,
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    return ret;
  }
};
productSchema.set('toJSON', jsonOptions);
saleSchema.set('toJSON', jsonOptions);

const Product = mongoose.models.Product || mongoose.model('Product', productSchema);
const Sale = mongoose.models.Sale || mongoose.model('Sale', saleSchema);

// ---------- Cached DB connection (needed for Vercel serverless) ----------
let cached = global._mongoose;
if (!cached) cached = global._mongoose = { conn: null, promise: null };

async function connectDB() {
  if (cached.conn) return cached.conn;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is missing');

  if (!cached.promise) {
    log('Connecting to MongoDB...');
    cached.promise = mongoose
      .connect(uri, {
        dbName: 'stockSaathi',
        bufferCommands: false,
        serverSelectionTimeoutMS: 8000
      })
      .then(async (m) => {
        log('✅ MongoDB connected successfully (database: stockSaathi)');
        if ((await Product.countDocuments()) === 0) {
          await Product.insertMany([
            { name: 'Basmati Rice', category: 'Grocery', price: 89, quantity: 24 },
            { name: 'Sunflower Oil', category: 'Grocery', price: 145, quantity: 8 },
            { name: 'Tea 250g', category: 'Beverages', price: 120, quantity: 3 },
            { name: 'Dishwashing Liquid', category: 'Household', price: 99, quantity: 0 }
          ]);
          log('Added sample products (database was empty)');
        }
        return m;
      })
      .catch((err) => {
        cached.promise = null;
        logDetailedError('❌ MongoDB connection FAILED', err);
        throw err;
      });
  } else {
    log('Waiting for MongoDB connection already in progress...');
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

// Log every request
app.use((req, _res, next) => {
  log(`${req.method} ${req.originalUrl}`);
  next();
});

// Make sure DB is connected before any route runs
app.use(async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// ---------- Routes ----------
app.get('/api/health', (_req, res) =>
  res.json({
    ok: true,
    dbState: ['disconnected', 'connected', 'connecting', 'disconnecting'][mongoose.connection.readyState]
  })
);

app.get('/api/bootstrap', async (_req, res, next) => {
  try {
    const [products, sales] = await Promise.all([
      Product.find().sort({ createdAt: -1 }),
      Sale.find().sort({ date: -1 })
    ]);
    log(`Bootstrap loaded: ${products.length} products, ${sales.length} sales`);
    res.json({ products, sales });
  } catch (error) { next(error); }
});

app.post('/api/products', async (req, res, next) => {
  try {
    const { name, category, price, quantity } = req.body;
    if (!name || !category || Number(price) <= 0 || !Number.isInteger(Number(quantity)) || Number(quantity) < 0) {
      log('Rejected product: invalid details');
      return res.status(400).json({ error: 'Invalid product details' });
    }
    const product = await Product.create({
      name: name.trim(),
      category: category.trim(),
      price: Number(price),
      quantity: Number(quantity)
    });
    log(`Product added: ${product.name}`);
    res.status(201).json(product);
  } catch (error) { next(error); }
});

app.patch('/api/products/:id/restock', async (req, res, next) => {
  try {
    const quantity = Number(req.body.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      log('Rejected restock: invalid quantity');
      return res.status(400).json({ error: 'Enter a valid quantity' });
    }
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { $inc: { quantity } },
      { new: true, runValidators: true }
    );
    if (!product) {
      log(`Restock failed: product ${req.params.id} not found`);
      return res.status(404).json({ error: 'Product not found' });
    }
    log(`Restocked ${product.name} by ${quantity}`);
    res.json(product);
  } catch (error) { next(error); }
});

app.delete('/api/products/:id', async (req, res, next) => {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) {
      log(`Delete failed: product ${req.params.id} not found`);
      return res.status(404).json({ error: 'Product not found' });
    }
    log(`Product deleted: ${product.name}`);
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post('/api/sales', async (req, res, next) => {
  const quantity = Number(req.body.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    log('Rejected sale: invalid quantity');
    return res.status(400).json({ error: 'Enter a valid whole-number quantity' });
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const product = await Product.findById(req.body.productId).session(session);
    if (!product) throw Object.assign(new Error('Product not found'), { status: 404 });
    if (quantity > product.quantity)
      throw Object.assign(new Error(`Not enough stock. Only ${product.quantity} available.`), { status: 400 });

    product.quantity -= quantity;
    await product.save({ session });

    const sale = await Sale.create([{
      productId: product.id,
      productName: product.name,
      quantity,
      price: product.price,
      total: product.price * quantity,
      date: new Date()
    }], { session });

    await session.commitTransaction();
    log(`Sale recorded: ${quantity} x ${product.name}`);
    res.status(201).json({ product, sale: sale[0] });
  } catch (error) {
    await session.abortTransaction();
    next(error);
  } finally {
    session.endSession();
  }
});

// ---------- Error handler ----------
app.use((error, req, res, _next) => {
  logDetailedError(`Request failed: ${req.method} ${req.originalUrl}`, error);
  res.status(error.status || 500).json({
    error: error.message || 'Database server error',
    hint: explainError(error) || undefined
  });
});

export default app;