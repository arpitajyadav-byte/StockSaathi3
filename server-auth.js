import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

dotenv.config({ path: 'database.env' });

const app = express();
app.use(cors());
app.use(express.json());

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin', 'user'], default: 'user' }
}, { timestamps: true });

const productSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true },
  category: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 0, integer: true }
}, { timestamps: true });

const saleSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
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
    delete ret.passwordHash;
    return ret;
  }
};
userSchema.set('toJSON', jsonOptions);
productSchema.set('toJSON', jsonOptions);
saleSchema.set('toJSON', jsonOptions);

const User = mongoose.model('User', userSchema);
const Product = mongoose.model('Product', productSchema);
const Sale = mongoose.model('Sale', saleSchema);

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) throw new Error('JWT_SECRET is missing from database.env');

function auth(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Please log in' });
  try {
    req.user = jwt.verify(token, jwtSecret);
    next();
  } catch {
    res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  next();
}

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/auth/setup-status', async (_req, res, next) => {
  try {
    res.json({ needsInitialAdmin: await User.countDocuments() === 0 });
  } catch (error) { next(error); }
});

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2) return res.status(400).json({ error: 'Enter your name' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists' });

    const userCount = await User.countDocuments();
    if (userCount > 0) {
      const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
      let requester;
      try { requester = token ? jwt.verify(token, jwtSecret) : null; } catch { requester = null; }
      if (!requester || requester.role !== 'admin') return res.status(403).json({ error: 'Only an admin can create users' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const role = userCount === 0 ? 'admin' : 'user';
    const user = await User.create({ name, email, passwordHash, role });
    const accessToken = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, jwtSecret, { expiresIn: '7d' });
    res.status(201).json({ token: accessToken, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash)))
      return res.status(401).json({ error: 'Invalid email or password' });
    const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, jwtSecret, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

app.get('/api/me', auth, (req, res) => res.json({ user: req.user }));

app.get('/api/bootstrap', auth, async (req, res, next) => {
  try {
    const ownerId = req.user.id;
    const [products, sales] = await Promise.all([
      Product.find({ ownerId }).sort({ createdAt: -1 }),
      Sale.find({ ownerId }).sort({ date: -1 })
    ]);
    res.json({ products, sales });
  } catch (error) { next(error); }
});

app.post('/api/products', auth, async (req, res, next) => {
  try {
    const { name, category, price, quantity } = req.body;
    if (!name || !category || Number(price) <= 0 || !Number.isInteger(Number(quantity)) || Number(quantity) < 0)
      return res.status(400).json({ error: 'Invalid product details' });
    const product = await Product.create({ ownerId: req.user.id, name: name.trim(), category: category.trim(), price: Number(price), quantity: Number(quantity) });
    res.status(201).json(product);
  } catch (error) { next(error); }
});

app.patch('/api/products/:id/restock', auth, async (req, res, next) => {
  try {
    const quantity = Number(req.body.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ error: 'Enter a valid quantity' });
    const product = await Product.findOneAndUpdate({ _id: req.params.id, ownerId: req.user.id }, { $inc: { quantity } }, { new: true, runValidators: true });
    if (!product) return res.status(404).json({ error: 'Product not found' });
    res.json(product);
  } catch (error) { next(error); }
});

app.delete('/api/products/:id', auth, async (req, res, next) => {
  try {
    const product = await Product.findOneAndDelete({ _id: req.params.id, ownerId: req.user.id });
    if (!product) return res.status(404).json({ error: 'Product not found' });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post('/api/sales', auth, async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const quantity = Number(req.body.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ error: 'Enter a valid whole-number quantity' });
    const product = await Product.findOne({ _id: req.body.productId, ownerId: req.user.id }).session(session);
    if (!product) throw Object.assign(new Error('Product not found'), { status: 404 });
    if (quantity > product.quantity) throw Object.assign(new Error(`Not enough stock. Only ${product.quantity} available.`), { status: 400 });
    product.quantity -= quantity;
    await product.save({ session });
    const sale = await Sale.create([{ ownerId: req.user.id, productId: product.id, productName: product.name, quantity, price: product.price, total: product.price * quantity, date: new Date() }], { session });
    await session.commitTransaction();
    res.status(201).json({ product, sale: sale[0] });
  } catch (error) {
    await session.abortTransaction();
    next(error);
  } finally { session.endSession(); }
});

app.post('/api/admin/users', auth, adminOnly, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (name.length < 2) return res.status(400).json({ error: 'Enter the user name' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists' });
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name, email, passwordHash, role: 'user' });
    res.status(201).json({ user: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt } });
  } catch (error) { next(error); }
});

app.get('/api/admin/users', auth, adminOnly, async (_req, res, next) => {
  try {
    const users = await User.find().sort({ createdAt: -1 });
    const summary = await Promise.all(users.map(async user => {
      const [productCount, saleCount, sales] = await Promise.all([
        Product.countDocuments({ ownerId: user.id }),
        Sale.countDocuments({ ownerId: user.id }),
        Sale.find({ ownerId: user.id }).select('quantity total')
      ]);
      return { ...user.toJSON(), productCount, saleCount, unitsSold: sales.reduce((n, s) => n + s.quantity, 0), revenue: sales.reduce((n, s) => n + s.total, 0) };
    }));
    res.json({ users: summary });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.status || 500).json({ error: error.message || 'Database server error' });
});

const mongoUri = process.env.MONGODB_URI;
if (!mongoUri) throw new Error('MONGODB_URI is missing from database.env');

mongoose.connect(mongoUri, { dbName: 'stockSaathi' }).then(() => {
  const port = process.env.PORT || 3001;
  app.listen(port, () => console.log(`StockSaathi API listening on http://localhost:${port}`));
}).catch(error => {
  console.error('MongoDB connection failed:', error.message);
  process.exit(1);
});
