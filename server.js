import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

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
    cached.promise = mongoose
      .connect(uri, { dbName: 'stockSaathi', bufferCommands: false })
      .then(async (m) => {
        if ((await Product.countDocuments()) === 0) {
          await Product.insertMany([
            { name: 'Basmati Rice', category: 'Grocery', price: 89, quantity: 24 },
            { name: 'Sunflower Oil', category: 'Grocery', price: 145, quantity: 8 },
            { name: 'Tea 250g', category: 'Beverages', price: 120, quantity: 3 },
            { name: 'Dishwashing Liquid', category: 'Household', price: 99, quantity: 0 }
          ]);
        }
        return m;
      })
      .catch((err) => {
        cached.promise = null;
        throw err;
      });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}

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
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/bootstrap', async (_req, res, next) => {
  try {
    const [products, sales] = await Promise.all([
      Product.find().sort({ createdAt: -1 }),
      Sale.find().sort({ date: -1 })
    ]);
    res.json({ products, sales });
  } catch (error) { next(error); }
});

app.post('/api/products', async (req, res, next) => {
  try {
    const { name, category, price, quantity } = req.body;
    if (!name || !category || Number(price) <= 0 || !Number.isInteger(Number(quantity)) || Number(quantity) < 0)
      return res.status(400).json({ error: 'Invalid product details' });
    const product = await Product.create({
      name: name.trim(),
      category: category.trim(),
      price: Number(price),
      quantity: Number(quantity)
    });
    res.status(201).json(product);
  } catch (error) { next(error); }
});

app.patch('/api/products/:id/restock', async (req, res, next) => {
  try {
    const quantity = Number(req.body.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0)
      return res.status(400).json({ error: 'Enter a valid quantity' });
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { $inc: { quantity } },
      { new: true, runValidators: true }
    );
    if (!product) return res.status(404).json({ error: 'Product not found' });
    res.json(product);
  } catch (error) { next(error); }
});

app.delete('/api/products/:id', async (req, res, next) => {
  try {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post('/api/sales', async (req, res, next) => {
  const quantity = Number(req.body.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0)
    return res.status(400).json({ error: 'Enter a valid whole-number quantity' });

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
    res.status(201).json({ product, sale: sale[0] });
  } catch (error) {
    await session.abortTransaction();
    next(error);
  } finally {
    session.endSession();
  }
});

// ---------- Error handler ----------
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.status || 500).json({ error: error.message || 'Database server error' });
});

export default app;