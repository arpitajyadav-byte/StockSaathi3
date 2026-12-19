import { useEffect, useMemo, useState } from 'react';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

async function api(path, options) {
  const response = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || 'Database request failed');
  }
  return response.status === 204 ? null : response.json();
}

function statusFor(product) {
  if (product.quantity <= 0) return { key: 'out', label: 'Out of Stock' };
  if (product.quantity < 10) return { key: 'low', label: 'Low Stock' };
  return { key: 'in', label: 'In Stock' };
}

function Modal({ open, title, onClose, children }) {
  if (!open) return null;
  return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className="modal"><div className="modal-head"><h3>{title}</h3><button className="modal-close" onClick={onClose}>×</button></div><div className="modal-body">{children}</div></div>
  </div>;
}

export default function App() {
  const [products, setProducts] = useState(() => []);
  const [sales, setSales] = useState(() => []);
  const [section, setSection] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [salesSearch, setSalesSearch] = useState('');
  const [salesRange, setSalesRange] = useState('all');
  const [quickSale, setQuickSale] = useState(null);
  const [sale, setSale] = useState(null);
  const [restock, setRestock] = useState(null);
  const [remove, setRemove] = useState(null);

  useEffect(() => {
    api('/bootstrap')
      .then(({ products, sales }) => { setProducts(products); setSales(sales); })
      .catch(error => notify(error.message, true));
  }, []);

  const notify = (message, error = false) => {
    setToast({ message, error });
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => setToast(null), 3200);
  };

  const categories = [...new Set(products.map(p => p.category))].sort();
  const today = new Date().toDateString();
  const todaySales = sales.filter(s => new Date(s.date).toDateString() === today);
  const todayTotal = todaySales.reduce((sum, s) => sum + s.total, 0);

  const filteredProducts = useMemo(() => products.filter(p => {
    const status = statusFor(p);
    const query = search.toLowerCase().trim();
    return (!query || p.name.toLowerCase().includes(query) || p.category.toLowerCase().includes(query))
      && (categoryFilter === 'all' || p.category === categoryFilter)
      && (statusFilter === 'all' || status.key === statusFilter);
  }), [products, search, categoryFilter, statusFilter]);

  const addProduct = (data, reset) => {
    const name = data.name.trim(), category = data.category.trim(), price = Number(data.price), quantity = Number(data.quantity);
    if (name.length < 2) return 'Enter at least 2 characters';
    if (category.length < 2) return 'Enter a valid category';
    if (!Number.isFinite(price) || price <= 0) return 'Enter a price greater than 0';
    if (!Number.isInteger(quantity) || quantity < 0) return 'Enter a whole number 0 or more';
    api('/products', { method: 'POST', body: JSON.stringify({ name, category, price, quantity }) })
      .then(product => { setProducts(current => [product, ...current]); reset(); notify('Product added successfully'); })
      .catch(error => notify(error.message, true));
    return null;
  };

  const recordSale = (productId, quantity) => {
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) return 'Enter a valid whole-number quantity';
    api('/sales', { method: 'POST', body: JSON.stringify({ productId, quantity: qty }) })
      .then(({ product, sale }) => {
        setProducts(current => current.map(p => p.id === productId ? product : p));
        setSales(current => [sale, ...current]);
        notify(`Sale recorded — ${qty} × ${product.name}`);
      })
      .catch(error => notify(error.message, true));
    return null;
  };

  const navigate = (name) => { setSection(name); setSidebarOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const titles = { dashboard: 'Dashboard', inventory: 'Inventory', 'add-product': 'Add Product', sales: 'Sales History' };

  return <div className="app">
    <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
      <div className="brand"><div className="brand-mark"><Icon name="brand" /></div><div><div className="brand-name">Stock<span>Saathi</span></div><small>Smart shop, simple stock</small></div></div>
      <nav className="nav">
        <NavButton active={section === 'dashboard'} onClick={() => navigate('dashboard')} icon="dashboard" label="Dashboard" />
        <NavButton active={section === 'inventory'} onClick={() => navigate('inventory')} icon="inventory" label="Inventory" />
        <NavButton active={section === 'add-product'} onClick={() => navigate('add-product')} icon="add" label="Add Product" />
        <NavButton active={section === 'sales'} onClick={() => navigate('sales')} icon="sales" label="Sales History" />
      </nav>
      <div className="side-footer"><div className="shop-chip"><span className="shop-dot" />My Shop</div>StockSaathi v1.0</div>
    </aside>

    <main>
      <header className="topbar"><div style={{display:'flex',alignItems:'center',gap:10}}><button className="mobile-menu" onClick={() => setSidebarOpen(v => !v)}>☰</button><h1>{titles[section]}</h1></div><div className="date-chip">{new Date().toLocaleDateString('en-IN', { weekday:'long', day:'numeric', month:'long', year:'numeric' })}</div></header>

      {section === 'dashboard' && <Dashboard products={products} sales={sales} todayTotal={todayTotal} onAdd={addProduct} onSale={() => setQuickSale({ productId: products.find(p => p.quantity > 0)?.id || '', quantity: 1, error: '' })} onViewSales={() => navigate('sales')} />}
      {section === 'inventory' && <Inventory products={filteredProducts} categories={categories} search={search} setSearch={setSearch} categoryFilter={categoryFilter} setCategoryFilter={setCategoryFilter} statusFilter={statusFilter} setStatusFilter={setStatusFilter} onAdd={() => navigate('add-product')} onSale={(p) => setSale({ productId:p.id, quantity:1, error:'' })} onRestock={(p) => setRestock({ productId:p.id, quantity:1, error:'' })} onDelete={(p) => setRemove(p)} />}
      {section === 'add-product' && <AddProduct onAdd={addProduct} />}
      {section === 'sales' && <Sales sales={sales} search={salesSearch} setSearch={setSalesSearch} range={salesRange} setRange={setSalesRange} onSale={() => setQuickSale({ productId: products.find(p => p.quantity > 0)?.id || '', quantity: 1, error: '' })} />}
    </main>

    {quickSale && <QuickSaleModal data={quickSale} setData={setQuickSale} products={products} onClose={() => setQuickSale(null)} onSubmit={() => { const error=recordSale(quickSale.productId, quickSale.quantity); if(error)setQuickSale({...quickSale,error}); else setQuickSale(null); }} />}
    {sale && <SaleModal data={sale} setData={setSale} product={products.find(p=>p.id===sale.productId)} onClose={()=>setSale(null)} onSubmit={()=>{const error=recordSale(sale.productId,sale.quantity);if(error)setSale({...sale,error});else setSale(null)}} />}
    {restock && <RestockModal data={restock} setData={setRestock} product={products.find(p=>p.id===restock.productId)} onClose={()=>setRestock(null)} onSubmit={()=>{const qty=Number(restock.quantity);if(!Number.isInteger(qty)||qty<=0)setRestock({...restock,error:'Enter a valid quantity'});else api(`/products/${restock.productId}/restock`,{method:'PATCH',body:JSON.stringify({quantity:qty})}).then(product=>{setProducts(current=>current.map(p=>p.id===restock.productId?product:p));notify(`Stock updated — ${qty} units added`);setRestock(null)}).catch(error=>setRestock({...restock,error:error.message}))}} />}
    {remove && <Modal open title="Delete Product" onClose={()=>setRemove(null)}><p>Delete “{remove.name}”? This cannot be undone.</p><div className="modal-actions"><button className="secondary-btn" onClick={()=>setRemove(null)}>Cancel</button><button className="danger-btn" onClick={()=>api(`/products/${remove.id}`,{method:'DELETE'}).then(()=>{setProducts(current=>current.filter(p=>p.id!==remove.id));notify(`${remove.name} deleted`,true);setRemove(null)}).catch(error=>notify(error.message,true))}>Delete</button></div></Modal>}
    {toast && <div className="toast-area"><div className={`toast ${toast.error?'error':''}`}>{toast.message}</div></div>}
  </div>;
}

function NavButton({active,onClick,icon,label}){return <button className={`nav-btn ${active?'active':''}`} onClick={onClick}><span className="nav-icon"><Icon name={icon}/></span>{label}</button>}

function StatCard({label,value,warning=false,icon='products'}){return <article className={`stat-card ${warning?'warning':''}`}><div><div className="stat-label">{label}</div><div className="stat-value">{value}</div></div><div className="stat-icon"><Icon name={icon}/></div></article>}

function ProductForm({prefix='',onSubmit,compact=false}){const [data,setData]=useState({name:'',category:'',price:'',quantity:''});const [errors,setErrors]=useState({});const set=(key,value)=>setData(v=>({...v,[key]:value}));const submit=e=>{e.preventDefault();const error=onSubmit(data,()=>setData({name:'',category:'',price:'',quantity:''}));if(error)setErrors({general:error});else setErrors({});};return <form className={compact?'quick-form':'product-form'} onSubmit={submit} noValidate><div className="form-grid"><Field id={`${prefix}name`} label="Product name" value={data.name} placeholder="e.g. Basmati Rice" onChange={v=>set('name',v)} /><Field id={`${prefix}category`} label="Category" value={data.category} placeholder="e.g. Grocery" onChange={v=>set('category',v)} /><Field id={`${prefix}price`} label="Price (₹)" type="number" value={data.price} placeholder="0.00" onChange={v=>set('price',v)} /><Field id={`${prefix}quantity`} label="Starting quantity" type="number" value={data.quantity} placeholder="0" onChange={v=>set('quantity',v)} /></div>{errors.general&&<div className="field-error">{errors.general}</div>}<button className="primary-btn" type="submit">＋ Add Product</button></form>}
function Field({id,label,type='text',value,placeholder,onChange}){return <div className="field"><label htmlFor={id}>{label}</label><input id={id} type={type} value={value} placeholder={placeholder} onChange={e=>onChange(e.target.value)} /></div>}

function Dashboard({products,sales,todayTotal,onAdd,onSale,onViewSales}){const totalStock=products.reduce((n,p)=>n+p.quantity,0);return <section className="section active"><div className="cards"><StatCard label="Total Products" value={products.length} icon="products"/><StatCard label="Stock Units" value={totalStock} icon="stock"/><StatCard label="Today's Sales" value={currency.format(todayTotal)} icon="money"/><StatCard label="Low Stock" value={products.filter(p=>p.quantity<10).length} warning icon="warning"/></div><div className="dashboard-grid"><div className="card"><div className="card-header"><h2>Add New Product</h2></div><ProductForm prefix="q" onSubmit={onAdd} compact /></div><div className="card"><div className="card-header"><h2>Recent Sales</h2><div className="topbar-actions"><button className="secondary-btn" onClick={onSale}>＋ Sell Item</button><button className="secondary-btn" onClick={onViewSales}>View all</button></div></div><RecentSales sales={sales}/></div></div></section>}
function RecentSales({sales}){return <div className="recent-list">{sales.length?sales.slice(0,5).map(s=><div className="recent-row" key={s.id}><div className="product-avatar">{s.productName[0]?.toUpperCase()}</div><div className="recent-info"><strong>{s.productName}</strong><span>{s.quantity} unit{s.quantity===1?'':'s'} sold</span></div><div className="recent-amount">{currency.format(s.total)}<span>{new Date(s.date).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}</span></div></div>):<div className="empty">No sales recorded yet</div>}</div>}

function Inventory({products,categories,search,setSearch,categoryFilter,setCategoryFilter,statusFilter,setStatusFilter,onAdd,onSale,onRestock,onDelete}){return <section className="section active"><div className="section-head"><div><h2>Products</h2><p>Manage stock and keep your shop up to date</p></div><button className="primary-btn" onClick={onAdd}>＋ Add Product</button></div><div className="card"><div style={{padding:'14px 14px 0'}}><div className="toolbar"><div className="search-wrap"><Icon name="search"/><input type="search" placeholder="Search by product or category" value={search} onChange={e=>setSearch(e.target.value)} /></div><select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="all">All categories</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">All stock status</option><option value="in">In Stock</option><option value="low">Low Stock</option><option value="out">Out of Stock</option></select></div></div><div className="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead><tbody>{products.length?products.map(p=>{const st=statusFor(p);return <tr key={p.id}><td><div className="product-cell"><div className="product-avatar">{p.name[0].toUpperCase()}</div><div><strong>{p.name}</strong><span>ID: {p.id.slice(-6).toUpperCase()}</span></div></div></td><td>{p.category}</td><td><strong>{currency.format(p.price)}</strong></td><td className="stock">{p.quantity}</td><td><span className={`status ${st.key}`}>{st.label}</span></td><td><div className="actions"><button className="icon-btn" title="Record sale" onClick={()=>onSale(p)}><Icon name="sale"/></button><button className="icon-btn" title="Restock" onClick={()=>onRestock(p)}><Icon name="restock"/></button><button className="icon-btn delete" title="Delete" onClick={()=>onDelete(p)}><Icon name="delete"/></button></div></td></tr>}):<tr><td colSpan="6"><div className="empty">No products match these filters</div></td></tr>}</tbody></table></div></div></section>}

function AddProduct({onAdd}){return <section className="section active"><div className="section-head"><div><h2>Add a New Product</h2><p>Enter the details to add it to your inventory</p></div></div><div className="full-form"><div className="card"><ProductForm onSubmit={onAdd}/></div></div></section>}

function Sales({sales,search,setSearch,range,setRange,onSale}){const now=new Date(),today=now.toDateString(),todaySales=sales.filter(s=>new Date(s.date).toDateString()===today);const cutoff=new Date();cutoff.setDate(cutoff.getDate()-7);const filtered=sales.filter(s=>{const date=new Date(s.date);const rangeMatch=range==='all'||(range==='today'?date.toDateString()===today:date>=cutoff);return rangeMatch&&(!search||s.productName.toLowerCase().includes(search.toLowerCase()))});const totals=new Map();sales.forEach(s=>{const key=s.productId||s.productName;const item=totals.get(key)||{name:s.productName,quantity:0,revenue:0};item.quantity+=s.quantity;item.revenue+=s.total;totals.set(key,item)});const top=[...totals.values()].sort((a,b)=>b.quantity-a.quantity).slice(0,3);return <section className="section active"><div className="section-head"><div><h2>Sales History</h2><p>Record sales, monitor popular items, and review every transaction</p></div><button className="primary-btn" onClick={onSale}>＋ Sell Item</button></div><div className="section-head history-head"><div><h2>Transaction history</h2><p>Stock is reduced automatically when a sale is recorded</p></div></div><div className="toolbar sales-toolbar"><div className="search-wrap"><Icon name="search"/><input type="search" placeholder="Search sales by item" value={search} onChange={e=>setSearch(e.target.value)} /></div><div className="filter-pills">{[['all','All time'],['today','Today'],['7','Last 7 days']].map(([value,label])=><button type="button" key={value} className={`filter-btn ${range===value?'active':''}`} onClick={()=>setRange(value)}>{label}</button>)}</div></div><div className="card"><div className="table-wrap"><table><thead><tr><th>Product</th><th>Quantity Sold</th><th>Unit Price</th><th>Total Amount</th><th>Date &amp; Time</th></tr></thead><tbody>{filtered.length?filtered.map(s=><tr key={s.id}><td><strong>{s.productName}</strong></td><td>{s.quantity}</td><td>{currency.format(s.price)}</td><td><strong>{currency.format(s.total)}</strong></td><td>{new Date(s.date).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}</td></tr>):<tr><td colSpan="5"><div className="empty">No sales match these filters</div></td></tr>}</tbody></table></div></div></section>}

function QuickSaleModal({data,setData,products,onClose,onSubmit}){const available=products.filter(p=>p.quantity>0);const product=available.find(p=>p.id===data.productId);return <Modal open title="Sell an Item" onClose={onClose}><div className="field"><label>Product</label><select value={data.productId} onChange={e=>setData({...data,productId:e.target.value,error:''})}>{available.length?available.map(p=><option key={p.id} value={p.id}>{p.name} — {p.quantity} available</option>):<option value="">No items in stock</option>}</select></div><p style={{margin:'12px 0'}}>{product?`${product.quantity} units available · ${currency.format(product.price)} each`:'No products currently have stock available.'}</p><div className="field"><label>Quantity sold</label><input type="number" min="1" step="1" value={data.quantity} onChange={e=>setData({...data,quantity:e.target.value,error:''})}/>{data.error&&<div className="field-error">{data.error}</div>}</div><div className="modal-actions"><button className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" disabled={!available.length} onClick={onSubmit}>Complete Sale</button></div></Modal>}
function SaleModal({data,setData,product,onClose,onSubmit}){return <Modal open title="Record a Sale" onClose={onClose}><p>{product.name} — {product.quantity} units available at {currency.format(product.price)} each</p><div className="field"><label>Quantity sold</label><input type="number" min="1" step="1" value={data.quantity} onChange={e=>setData({...data,quantity:e.target.value,error:''})}/>{data.error&&<div className="field-error">{data.error}</div>}</div><div className="modal-actions"><button className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" onClick={onSubmit}>Record Sale</button></div></Modal>}
function RestockModal({data,setData,product,onClose,onSubmit}){return <Modal open title="Restock Product" onClose={onClose}><p>{product.name} — currently {product.quantity} units in stock</p><div className="field"><label>Quantity to add</label><input type="number" min="1" step="1" value={data.quantity} onChange={e=>setData({...data,quantity:e.target.value,error:''})}/>{data.error&&<div className="field-error">{data.error}</div>}</div><div className="modal-actions"><button className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" onClick={onSubmit}>Add Stock</button></div></Modal>}

function Icon({ name }) {
  const common = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  if (name === 'brand') return <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m5 11 11-6 11 6v12l-11 6-11-6V11Z"/><path d="m5 11 11 6 11-6M16 17v12"/><path d="m10 20 4 2.2 3-2 2 1.1 4-2.3" stroke="#b9f4d0" strokeWidth="2.2"/><path d="m19 19 4 .1-.1 3.8" stroke="#b9f4d0" strokeWidth="2.2"/></svg>;
  if (name === 'dashboard') return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>;
  if (name === 'inventory') return <svg {...common}><path d="M4 7h16M5 7l1 13h12l1-13M9 7V4h6v3"/></svg>;
  if (name === 'add') return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>;
  if (name === 'sales') return <svg {...common}><path d="M3 3v18h18M7 16l4-5 3 3 5-7"/></svg>;
  if (name === 'products') return <svg {...common}><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>;
  if (name === 'stock') return <svg {...common}><path d="M3 7h18v13H3zM3 7l3-4h12l3 4"/><path d="M8 11h8"/></svg>;
  if (name === 'money') return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M15 8.5c-.7-.6-1.7-1-3-1-1.7 0-3 1-3 2.2 0 3.5 6 1.4 6 4.6 0 1.2-1.3 2.2-3 2.2-1.3 0-2.5-.4-3.2-1.1M12 6v12"/></svg>;
  if (name === 'warning') return <svg {...common}><path d="M12 3 2 21h20L12 3zM12 9v5M12 17v.5"/></svg>;
  if (name === 'sale') return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 7v10M8.5 9.5c0-1.1 1.3-2 3.5-2s3.5.9 3.5 2-1.3 2-3.5 2-3.5.9-3.5 2 1.3 2 3.5 2 3.5-.9 3.5-2"/></svg>;
  if (name === 'restock') return <svg {...common}><path d="M12 5v14M5 12h14"/></svg>;
  if (name === 'delete') return <svg {...common}><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>;
  if (name === 'search') return <svg {...common}><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>;
  return null;
}
