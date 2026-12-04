// app.js — Lógica completa MoreiraArtes (Vitrine, Carrinho, Checkout, Orçamento 3D e Admin)
import { db, auth, WHATSAPP_LOJA } from "./firebase.js";
import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// =========================================================================
// ESTADO GLOBAL DA APLICAÇÃO (PREVENÇÃO DE LEITURAS EXCESSIVAS NO FIRESTORE)
// =========================================================================
let produtosCache = []; // Carregado 1 única vez no load e atualizado apenas após CRUD do admin
let activeCategory = "Todos";
let searchQuery = "";
let cart = JSON.parse(localStorage.getItem("moreiraartes_cart") || "[]");
let simulatedShippingCost = null;
let selectedProductModal = null;

const FREE_SHIPPING_THRESHOLD = 499.0;
const FALLBACK_IMAGE =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#0B0D13"/>
      <polygon points="300,110 365,148 365,222 300,260 235,222 235,148" fill="#151924" stroke="#F59E0B" stroke-width="5"/>
      <text x="300" y="195" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif" font-weight="bold" font-size="28">MA 3D</text>
      <text x="300" y="315" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="18">MoreiraArtes • Impressão 3D</text>
    </svg>
  `);

// =========================================================================
// UTILITÁRIOS DE FORMATAÇÃO E VALIDAÇÃO
// =========================================================================
const formatBRL = (value) =>
  Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function maskCPF(v) {
  return v
    .replace(/\D/g, "")
    .slice(0, 11)
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

function validateCPF(cpf) {
  const clean = cpf.replace(/\D/g, "");
  if (clean.length !== 11 || /^(\d)\1+$/.test(clean)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(clean.charAt(i)) * (10 - i);
  let rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  if (rev !== parseInt(clean.charAt(9))) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(clean.charAt(i)) * (11 - i);
  rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  return rev === parseInt(clean.charAt(10));
}

function maskPhone(v) {
  const digits = v.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 10) {
    return digits.replace(/(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  }
  return digits.replace(/(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

function maskCEP(v) {
  return v.replace(/\D/g, "").slice(0, 8).replace(/(\d{5})(\d)/, "$1-$2");
}

function openWhatsApp(phone, message) {
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  if (!cleanPhone) {
    alert("Número de WhatsApp da loja não configurado no arquivo firebase.js.");
    return;
  }
  const finalPhone = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;
  const url = `https://wa.me/${finalPhone}?text=${encodeURIComponent(message)}`;
  
  // Redireciona na mesma aba para evitar bloqueio de pop-up em celulares e navegadores
  window.location.href = url;
}

// =========================================================================
// 1. SEED SEGURO E CARREGAMENTO ÚNICO DE PRODUTOS (FIRESTORE)
// =========================================================================
const INITIAL_SEED_PRODUCTS = [
  {
    nome: "Goku Super Saiyajin — Kamehameha Diorama",
    preco: 269.90,
    adicionalPintura: 130.00,
    franquia: "Dragon Ball",
    material: "Resina 8K",
    tamanho: "1/6 - 29cm",
    prazo: "5 dias úteis",
    imagem: "https://images.unsplash.com/photo-1608889476561-6242cfdbf622?auto=format&fit=crop&w=800&q=80",
    descricao: "Escultura detalhada em Resina 8K com base translúcida de energia e alta definição muscular."
  },
  {
    nome: "Monkey D. Luffy — Gear 5 Sun God Nika",
    preco: 289.90,
    adicionalPintura: 140.00,
    franquia: "One Piece",
    material: "Resina 8K",
    tamanho: "1/7 - 26cm",
    prazo: "6 dias úteis",
    imagem: "https://images.unsplash.com/photo-1618336753974-aae8e04506aa?auto=format&fit=crop&w=800&q=80",
    descricao: "Pose dinâmica cercada por nuvens esculpidas em alta resolução com encaixes magnéticos."
  },
  {
    nome: "Satoru Gojo — Expansão de Domínio Vazio Roxo",
    preco: 259.90,
    adicionalPintura: 120.00,
    franquia: "Jujutsu Kaisen",
    material: "Resina 8K",
    tamanho: "1/6 - 30cm",
    prazo: "5 dias úteis",
    imagem: "https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=800&q=80",
    descricao: "Acabamento ultrafino em resina fotopolimerizável com base temática de escombros urbanos."
  },
  {
    nome: "Tanjiro Kamado — Hinokami Kagura",
    preco: 239.90,
    adicionalPintura: 115.00,
    franquia: "Demon Slayer",
    material: "Resina 8K",
    tamanho: "1/8 - 23cm",
    prazo: "4 dias úteis",
    imagem: "https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?auto=format&fit=crop&w=800&q=80",
    descricao: "Efeitos de chamas esculpidos ao redor da lâmina Nichirin com excelente nível de detalhamento."
  },
  {
    nome: "Busto Batman — The Dark Knight",
    preco: 199.90,
    adicionalPintura: 110.00,
    franquia: "Marvel/DC",
    material: "Resina 8K",
    tamanho: "1/4 - 22cm",
    prazo: "4 dias úteis",
    imagem: "https://images.unsplash.com/photo-1509347528160-9a9e33742cdb?auto=format&fit=crop&w=800&q=80",
    descricao: "Busto colecionável com textura de armadura tática e pedestal clássico."
  },
  {
    nome: "Suporte Controle & Headset — Dragão Oriental 3D",
    preco: 139.90,
    adicionalPintura: 70.00,
    franquia: "Peças 3D Custom",
    material: "PLA+",
    tamanho: "Único - 25cm",
    prazo: "3 dias úteis",
    imagem: "https://images.unsplash.com/photo-1581092160562-40aa08e78837?auto=format&fit=crop&w=800&q=80",
    descricao: "Impresso em PLA+ de alta densidade mecânica para setups gamers e decoração geek."
  }
];

async function seedProdutosIfEmpty() {
  const produtosRef = collection(db, "produtos");
  const snapshot = await getDocs(produtosRef);

  if (snapshot.empty) {
    console.info("Coleção 'produtos' vazia. Executando carga inicial (seed)...");
    for (const item of INITIAL_SEED_PRODUCTS) {
      await addDoc(produtosRef, {
        ...item,
        criadoEm: serverTimestamp()
      });
    }
    const newSnapshot = await getDocs(produtosRef);
    return newSnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function loadProductsOnce(forceRefresh = false) {
  const grid = document.getElementById("productsGrid");
  if (!forceRefresh && produtosCache.length > 0) {
    renderProducts();
    return;
  }

  grid.innerHTML = `<div class="col-span-full text-center py-12 text-slate-500 font-medium">Carregando catálogo 3D...</div>`;

  try {
    produtosCache = await seedProdutosIfEmpty();
    renderProducts();
    if (document.getElementById("adminProductsList")) {
      renderAdminProductsList();
    }
  } catch (err) {
    console.error("Erro ao carregar produtos:", err);
    grid.innerHTML = `
      <div class="col-span-full bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center text-sm text-amber-900">
        <strong>Atenção:</strong> Configure suas chaves do Firebase no arquivo <code>firebase.js</code> para conectar ao Firestore.
      </div>`;
  }
}

// =========================================================================
// 2. VITRINE PÚBLICA, BUSCA E FILTRO POR CATEGORIAS
// =========================================================================
function renderProducts() {
  const grid = document.getElementById("productsGrid");
  const counter = document.getElementById("catalogCounter");

  const filtered = produtosCache.filter((p) => {
    const matchCat = activeCategory === "Todos" || p.franquia === activeCategory;
    const term = searchQuery.toLowerCase().trim();
    const matchSearch =
      !term ||
      p.nome?.toLowerCase().includes(term) ||
      p.franquia?.toLowerCase().includes(term) ||
      p.material?.toLowerCase().includes(term);
    return matchCat && matchSearch;
  });

  counter.textContent = `${filtered.length} ${filtered.length === 1 ? "peça encontrada" : "peças encontradas"}`;

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full text-center py-16 bg-white rounded-3xl border border-slate-200">
        <p class="font-display font-bold text-lg text-slate-700">Nenhuma peça encontrada com esse filtro.</p>
        <p class="text-sm text-slate-500 mt-1">Tente outra categoria ou solicite uma peça personalizada abaixo!</p>
      </div>`;
    return;
  }

  grid.innerHTML = filtered
    .map(
      (prod) => `
      <article class="bg-white rounded-3xl border border-slate-200/90 overflow-hidden shadow-xs hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between group">
        <div>
          <div class="relative h-64 bg-slate-900 overflow-hidden">
            <img src="${prod.imagem}" alt="${prod.nome}"
              onerror="this.onerror=null;this.src='${FALLBACK_IMAGE}';"
              class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
            <span class="absolute top-3 left-3 px-3 py-1 rounded-full bg-moreira-dark/90 backdrop-blur-xs text-moreira-accent text-[11px] font-bold uppercase tracking-wider">
              ${prod.franquia}
            </span>
            <span class="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-white/95 text-moreira-dark text-[11px] font-extrabold shadow">
              ${prod.material}
            </span>
          </div>

          <div class="p-5 space-y-2.5">
            <h3 class="font-display font-extrabold text-lg text-moreira-dark leading-snug line-clamp-2">
              ${prod.nome}
            </h3>

            <div class="flex flex-wrap items-center gap-2 text-xs text-slate-600 font-medium">
              <span class="px-2.5 py-1 rounded-md bg-slate-100">Escala: <strong>${prod.tamanho}</strong></span>
              <span class="px-2.5 py-1 rounded-md bg-amber-50 text-amber-800">Produção: <strong>${prod.prazo}</strong></span>
            </div>
          </div>
        </div>

        <div class="px-5 pb-5 pt-2 flex items-center justify-between border-t border-slate-100 mt-2">
          <div>
            <span class="block text-[11px] text-slate-400 font-medium">A partir de (Primer)</span>
            <span class="font-display font-black text-xl text-moreira-dark">${formatBRL(prod.preco)}</span>
          </div>
          <button data-prod-id="${prod.id}"
            class="btn-open-product px-4 py-2.5 rounded-xl bg-moreira-dark hover:bg-moreira-ember text-white font-display font-bold text-xs uppercase tracking-wider transition">
            Escolher Acabamento
          </button>
        </div>
      </article>
    `
    )
    .join("");

  document.querySelectorAll(".btn-open-product").forEach((btn) => {
    btn.addEventListener("click", () => openProductModal(btn.dataset.prodId));
  });
}

// =========================================================================
// MODAL DE DETALHES DO PRODUTO
// =========================================================================
function openProductModal(prodId) {
  const prod = produtosCache.find((p) => p.id === prodId);
  if (!prod) return;
  selectedProductModal = prod;

  const adicional = Number(prod.adicionalPintura ?? 120);
  const precoPintado = Number(prod.preco) + adicional;

  const imgEl = document.getElementById("modalProdImg");
  imgEl.src = prod.imagem;
  imgEl.onerror = () => { imgEl.src = FALLBACK_IMAGE; };

  document.getElementById("modalProdFranquia").textContent = prod.franquia;
  document.getElementById("modalProdNome").textContent = prod.nome;
  document.getElementById("modalProdMaterial").textContent = `Material: ${prod.material}`;
  document.getElementById("modalProdTamanho").textContent = `Escala: ${prod.tamanho}`;
  document.getElementById("modalProdPrazo").textContent = `Produção: ${prod.prazo}`;
  document.getElementById("modalProdDesc").textContent =
    prod.descricao || "Peça impressa sob demanda com controle rigoroso de cura e acabamento.";

  document.getElementById("modalPriceBase").textContent = formatBRL(prod.preco);
  document.getElementById("modalPricePainted").textContent = formatBRL(precoPintado);

  document.querySelector('input[name="productFinish"][value="primer"]').checked = true;

  const waMsg = `Olá MoreiraArtes! Tenho uma dúvida sobre a peça *${prod.nome}* (${prod.franquia} - ${prod.tamanho}).`;
  document.getElementById("btnModalWhatsappQuestion").href =
    `https://wa.me/${WHATSAPP_LOJA}?text=${encodeURIComponent(waMsg)}`;

  const modal = document.getElementById("productModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeProductModal() {
  const modal = document.getElementById("productModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

// =========================================================================
// 3. CARRINHO LATERAL, FRETE GRÁTIS E CHECKOUT RÁPIDO
// =========================================================================
function saveCart() {
  localStorage.setItem("moreiraartes_cart", JSON.stringify(cart));
  renderCart();
}

function addToCart(prod, finishType) {
  const adicional = Number(prod.adicionalPintura ?? 120);
  const isPainted = finishType === "pintado";
  const acabamentoLabel = isPainted
    ? "Pintado à Mão (Acabamento Colecionador)"
    : "Sem Pintura (Primer Cinza)";
  const unitPrice = isPainted ? Number(prod.preco) + adicional : Number(prod.preco);
  const cartKey = `${prod.id}_${finishType}`;

  const existing = cart.find((item) => item.key === cartKey);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      key: cartKey,
      productId: prod.id,
      nome: prod.nome,
      franquia: prod.franquia,
      material: prod.material,
      tamanho: prod.tamanho,
      acabamento: acabamentoLabel,
      unitPrice,
      imagem: prod.imagem,
      qty: 1
    });
  }

  saveCart();
  closeProductModal();
  openCartDrawer();
}

function updateCartQty(key, delta) {
  const idx = cart.findIndex((i) => i.key === key);
  if (idx === -1) return;
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  saveCart();
}

function getCartTotals() {
  const subtotal = cart.reduce((acc, item) => acc + item.unitPrice * item.qty, 0);
  const isFreeShipping = subtotal >= FREE_SHIPPING_THRESHOLD;
  const shipping = subtotal === 0 ? 0 : isFreeShipping ? 0 : simulatedShippingCost ?? 0;
  const total = subtotal + shipping;
  return { subtotal, isFreeShipping, shipping, total };
}

function renderCart() {
  const listEl = document.getElementById("cartItemsList");
  const badgeEl = document.getElementById("cartBadge");
  const subtotalEl = document.getElementById("cartSubtotal");
  const shippingEl = document.getElementById("cartShippingValue");
  const totalEl = document.getElementById("cartTotal");
  const checkoutBtn = document.getElementById("btnProceedCheckout");

  const totalItems = cart.reduce((acc, i) => acc + i.qty, 0);
  badgeEl.textContent = totalItems;

  const { subtotal, isFreeShipping, shipping, total } = getCartTotals();

  // Atualiza barra de progresso Frete Grátis (> R$ 499,00)
  const progressPct = Math.min(100, (subtotal / FREE_SHIPPING_THRESHOLD) * 100);
  document.getElementById("freeShippingBar").style.width = `${progressPct}%`;
  const freeTextEl = document.getElementById("freeShippingText");
  if (isFreeShipping) {
    freeTextEl.innerHTML = `🎉 Parabéns! Você desbloqueou <span class="text-emerald-700 underline">FRETE GRÁTIS</span>!`;
  } else {
    const missing = FREE_SHIPPING_THRESHOLD - subtotal;
    freeTextEl.innerHTML = `Faltam <span class="text-moreira-ember">${formatBRL(missing)}</span> para ganhar <strong>FRETE GRÁTIS</strong>!`;
  }

  if (cart.length === 0) {
    listEl.innerHTML = `
      <div class="text-center py-12 text-slate-400">
        <p class="font-display font-bold text-slate-600">Seu carrinho está vazio</p>
        <p class="text-xs mt-1">Escolha uma Action Figure no catálogo para começar.</p>
      </div>`;
    checkoutBtn.disabled = true;
  } else {
    checkoutBtn.disabled = false;
    listEl.innerHTML = cart
      .map(
        (item) => `
        <div class="flex gap-3.5 p-3 rounded-2xl bg-slate-50 border border-slate-200">
          <img src="${item.imagem}" onerror="this.src='${FALLBACK_IMAGE}'" class="w-16 h-20 rounded-xl object-cover bg-slate-900 shrink-0" />
          <div class="flex-1 min-w-0">
            <h4 class="font-display font-bold text-sm text-moreira-dark truncate">${item.nome}</h4>
            <span class="inline-block text-[11px] font-semibold text-moreira-ember bg-amber-50 px-2 py-0.5 rounded mt-0.5">
              ${item.acabamento}
            </span>
            <div class="flex items-center justify-between mt-2">
              <span class="font-bold text-sm text-slate-900">${formatBRL(item.unitPrice * item.qty)}</span>
              <div class="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-2 py-0.5">
                <button data-key="${item.key}" data-delta="-1" class="btn-qty font-bold text-slate-600 hover:text-moreira-crimson">-</button>
                <span class="text-xs font-bold w-4 text-center">${item.qty}</span>
                <button data-key="${item.key}" data-delta="1" class="btn-qty font-bold text-slate-600 hover:text-emerald-600">+</button>
              </div>
            </div>
          </div>
        </div>
      `
      )
      .join("");

    document.querySelectorAll(".btn-qty").forEach((btn) => {
      btn.addEventListener("click", () => updateCartQty(btn.dataset.key, Number(btn.dataset.delta)));
    });
  }

  subtotalEl.textContent = formatBRL(subtotal);
  if (subtotal === 0) {
    shippingEl.textContent = "A calcular";
  } else if (isFreeShipping) {
    shippingEl.innerHTML = `<span class="text-emerald-600 font-bold">GRÁTIS</span>`;
  } else if (simulatedShippingCost !== null) {
    shippingEl.textContent = formatBRL(shipping);
  } else {
    shippingEl.textContent = "A calcular";
  }
  totalEl.textContent = formatBRL(total);
}

function openCartDrawer() {
  document.getElementById("cartDrawerBackdrop").classList.remove("hidden");
  document.getElementById("cartDrawer").classList.remove("translate-x-full");
}

function closeCartDrawer() {
  document.getElementById("cartDrawerBackdrop").classList.add("hidden");
  document.getElementById("cartDrawer").classList.add("translate-x-full");
}

// =========================================================================
// INTEGRAÇÃO VIACEP + CHECKOUT RÁPIDO -> FIRESTORE + WHATSAPP
// =========================================================================
async function fetchAddressByCEP(cepValue) {
  const cleanCep = cepValue.replace(/\D/g, "");
  if (cleanCep.length !== 8) return;

  try {
    const res = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`);
    const data = await res.json();
    if (!data.erro) {
      document.getElementById("chkRua").value = data.logradouro || "";
      document.getElementById("chkBairro").value = data.bairro || "";
      document.getElementById("chkCidadeUf").value = `${data.localidade} / ${data.uf}`;
      document.getElementById("chkNumero").focus();
    }
  } catch (err) {
    console.warn("Não foi possível consultar o ViaCEP:", err);
  }
}

async function handleCheckoutSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById("btnConfirmOrder");
  const nome = document.getElementById("chkNome").value.trim();
  const cpf = document.getElementById("chkCpf").value.trim();
  const whatsapp = document.getElementById("chkWhatsapp").value.trim();
  const cep = document.getElementById("chkCep").value.trim();
  const rua = document.getElementById("chkRua").value.trim();
  const numero = document.getElementById("chkNumero").value.trim();
  const complemento = document.getElementById("chkComplemento").value.trim();
  const bairro = document.getElementById("chkBairro").value.trim();
  const cidadeUf = document.getElementById("chkCidadeUf").value.trim();
  const pagamento = document.getElementById("chkPagamento").value;
  const observacoes = document.getElementById("chkObs").value.trim();

  if (!validateCPF(cpf)) {
    document.getElementById("cpfErrorMsg").classList.remove("hidden");
    document.getElementById("chkCpf").focus();
    return;
  }
  document.getElementById("cpfErrorMsg").classList.add("hidden");

  btn.disabled = true;
  btn.textContent = "Registrando pedido...";

  const { subtotal, isFreeShipping, shipping, total } = getCartTotals();
  const finalTotal = pagamento.includes("PIX") ? total * 0.95 : total;
  const codigoPedido = `#MA-${Math.floor(1000 + Math.random() * 9000)}`;
  const enderecoCompleto = `${rua}, nº ${numero}${complemento ? ` (${complemento})` : ""} - ${bairro}, ${cidadeUf} - CEP: ${cep}`;

  const clienteData = {
    nome,
    cpf,
    whatsapp,
    endereco: { cep, rua, numero, complemento, bairro, cidadeUf, enderecoCompleto },
    atualizadoEm: serverTimestamp()
  };

  const pedidoData = {
    codigo: codigoPedido,
    dataHora: new Date().toLocaleString("pt-BR"),
    criadoEm: serverTimestamp(),
    cliente: { nome, cpf, whatsapp, enderecoCompleto },
    itens: cart.map((i) => ({
      nome: i.nome,
      acabamento: i.acabamento,
      quantidade: i.qty,
      valorUnitario: i.unitPrice
    })),
    subtotal,
    frete: isFreeShipping ? 0 : shipping,
    formaPagamento: pagamento,
    observacoes: observacoes || "Nenhuma",
    valorTotal: Number(finalTotal.toFixed(2)),
    status: "Aguardando contato"
  };

  try {
    // 1. Salva na coleção 'clientes' e na coleção 'pedidos'
    await addDoc(collection(db, "clientes"), clienteData);
    await addDoc(collection(db, "pedidos"), pedidoData);

    // 2. Monta mensagem organizada para o WhatsApp
    const itensTexto = cart
      .map(
        (i, idx) =>
          `${idx + 1}. *${i.nome}* (${i.qty}x)\n   └ Acabamento: _${i.acabamento}_ — ${formatBRL(i.unitPrice * i.qty)}`
      )
      .join("\n");

    const msgWhatsApp =
        `*NOVO PEDIDO - MOREIRAARTES*\n` +
        `*Pedido:* ${codigoPedido}\n` +
        `--------------------\n` +
        `• *Cliente:* ${nome}\n` +
        `• *CPF:* ${cpf}\n` +
        `• *WhatsApp:* ${whatsapp}\n` +
        `• *Entrega:* ${enderecoCompleto}\n` +
        `--------------------\n` +
        `*Peças Escolhidas:*\n${itensTexto}\n` +
        `--------------------\n` +
        `• *Frete:* ${isFreeShipping ? "GRÁTIS" : formatBRL(shipping)}\n` +
        `• *Pagamento:* ${pagamento}\n` +
        `• *Obs:* ${observacoes || "Nenhuma"}\n` +
        `• *TOTAL FINAL:* *${formatBRL(finalTotal)}*`;

    // Limpa carrinho e fecha modal
    cart = [];
    saveCart();
    document.getElementById("checkoutModal").classList.add("hidden");
    document.getElementById("checkoutModal").classList.remove("flex");
    document.getElementById("checkoutForm").reset();

    // Redireciona para o WhatsApp
    openWhatsApp(WHATSAPP_LOJA, msgWhatsApp);
  } catch (err) {
    console.error("Erro ao salvar pedido:", err);
    alert("Erro ao registrar pedido no Firestore. Verifique sua conexão e regras do Firebase.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Confirmar Pedido e Enviar no WhatsApp";
  }
}

// =========================================================================
// 4. ENCOMENDAS PERSONALIZADAS (ORÇAMENTO 3D -> FIRESTORE + WHATSAPP)
// =========================================================================

async function handleQuoteSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById("btnSubmitQuote");
  btn.disabled = true;
  btn.textContent = "Enviando orçamento...";

  const nome = document.getElementById("quoteNome").value.trim();
  const whatsapp = document.getElementById("quoteWhatsapp").value.trim();
  const referencia = document.getElementById("quoteReferencia").value.trim();
  const altura = document.getElementById("quoteAltura").value.trim();
  const material = document.getElementById("quoteMaterial").value;
  const acabamento = document.querySelector('input[name="quoteAcabamento"]:checked')?.value || "A definir";

  const orcamentoData = {
    nome,
    whatsapp,
    referencia,
    alturaCm: Number(altura),
    material,
    acabamento,
    status: "Novo Orçamento",
    dataHora: new Date().toLocaleString("pt-BR"),
    criadoEm: serverTimestamp()
  };

  const msg =
    `*SOLICITACAO DE ORCAMENTO 3D - MOREIRAARTES*\n` +
    `--------------------\n` +
    `• *Cliente:* ${nome}\n` +
    `• *WhatsApp:* ${whatsapp}\n` +
    `• *STL / Referencia:* ${referencia}\n` +
    `• *Altura Desejada:* ${altura} cm\n` +
    `• *Material:* ${material}\n` +
    `• *Acabamento:* ${acabamento}\n` +
    `--------------------\n` +
    `Gostaria de saber o valor e prazo de producao para esta peca!`;

  try {
    await addDoc(collection(db, "orcamentos"), orcamentoData);
  } catch (err) {
    console.warn("Aviso ao registrar no Firestore (seguindo para o WhatsApp):", err);
  } finally {
    document.getElementById("customQuoteForm").reset();
    btn.disabled = false;
    btn.textContent = "Solicitar Orçamento no WhatsApp";
    openWhatsApp(WHATSAPP_LOJA, msg);
  }
}

// =========================================================================
// 5. PAINEL ADMINISTRATIVO TCC (FIREBASE AUTH + CRUD + PEDIDOS + ORÇAMENTOS)
// =========================================================================
function openAdminArea() {
  if (auth.currentUser) {
    openAdminDashboard();
  } else {
    const modal = document.getElementById("adminLoginModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function openAdminDashboard() {
  document.getElementById("adminLoginModal").classList.add("hidden");
  document.getElementById("adminLoginModal").classList.remove("flex");

  const dash = document.getElementById("adminDashboardModal");
  dash.classList.remove("hidden");
  dash.classList.add("flex");

  document.getElementById("adminUserEmailBadge").textContent = `Logado como: ${auth.currentUser?.email}`;
  renderAdminProductsList();
  loadAdminOrders();
  loadAdminQuotes();
}

function renderAdminProductsList() {
  const container = document.getElementById("adminProductsList");
  if (produtosCache.length === 0) {
    container.innerHTML = `<p class="text-sm text-slate-500">Nenhum produto cadastrado.</p>`;
    return;
  }

  container.innerHTML = produtosCache
    .map(
      (p) => `
      <div class="flex items-center justify-between gap-3 p-3.5 bg-white border border-slate-200 rounded-2xl">
        <div class="flex items-center gap-3 min-w-0">
          <img src="${p.imagem}" onerror="this.src='${FALLBACK_IMAGE}'" class="w-14 h-14 rounded-xl object-cover bg-slate-900 shrink-0" />
          <div class="min-w-0">
            <h5 class="font-display font-bold text-sm text-moreira-dark truncate">${p.nome}</h5>
            <p class="text-xs text-slate-500">${p.franquia} • ${p.material} • ${p.tamanho} • <strong>${formatBRL(p.preco)}</strong></p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button data-id="${p.id}" class="btn-edit-prod px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 text-xs font-bold">Editar</button>
          <button data-id="${p.id}" class="btn-del-prod px-3 py-1.5 rounded-lg bg-rose-100 text-rose-800 hover:bg-rose-200 text-xs font-bold">Excluir</button>
        </div>
      </div>
    `
    )
    .join("");

  document.querySelectorAll(".btn-edit-prod").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = produtosCache.find((item) => item.id === btn.dataset.id);
      if (!p) return;
      document.getElementById("adminFormTitle").textContent = "Editar Peça 3D";
      document.getElementById("prodEditId").value = p.id;
      document.getElementById("prodNome").value = p.nome;
      document.getElementById("prodPreco").value = p.preco;
      document.getElementById("prodAdicionalPintura").value = p.adicionalPintura ?? 120;
      document.getElementById("prodFranquia").value = p.franquia;
      document.getElementById("prodMaterial").value = p.material;
      document.getElementById("prodTamanho").value = p.tamanho;
      document.getElementById("prodPrazo").value = p.prazo;
      document.getElementById("prodImagem").value = p.imagem;
      document.getElementById("prodDescricao").value = p.descricao || "";
      updateImagePreview(p.imagem);
      document.getElementById("btnCancelEditProd").classList.remove("hidden");
    });
  });

  document.querySelectorAll(".btn-del-prod").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Deseja realmente excluir esta peça do catálogo?")) return;
      await deleteDoc(doc(db, "produtos", btn.dataset.id));
      await loadProductsOnce(true); // Atualiza lista somente após ação do admin
    });
  });
}

async function handleAdminSaveProduct(e) {
  e.preventDefault();
  const editId = document.getElementById("prodEditId").value;
  const payload = {
    nome: document.getElementById("prodNome").value.trim(),
    preco: Number(document.getElementById("prodPreco").value),
    adicionalPintura: Number(document.getElementById("prodAdicionalPintura").value),
    franquia: document.getElementById("prodFranquia").value,
    material: document.getElementById("prodMaterial").value,
    tamanho: document.getElementById("prodTamanho").value.trim(),
    prazo: document.getElementById("prodPrazo").value.trim(),
    imagem: document.getElementById("prodImagem").value.trim(),
    descricao: document.getElementById("prodDescricao").value.trim()
  };

  try {
    if (editId) {
      await updateDoc(doc(db, "produtos", editId), payload);
    } else {
      await addDoc(collection(db, "produtos"), { ...payload, criadoEm: serverTimestamp() });
    }
    resetAdminProductForm();
    await loadProductsOnce(true); // Atualiza vitrine e painel
  } catch (err) {
    console.error("Erro ao salvar produto:", err);
    alert("Erro ao salvar produto. Verifique se você está autenticado como Admin.");
  }
}

function resetAdminProductForm() {
  document.getElementById("adminProductForm").reset();
  document.getElementById("prodEditId").value = "";
  document.getElementById("adminFormTitle").textContent = "Cadastrar Nova Peça 3D";
  document.getElementById("btnCancelEditProd").classList.add("hidden");
  updateImagePreview("");
}

function updateImagePreview(url) {
  const img = document.getElementById("prodImgPreview");
  const placeholder = document.getElementById("prodImgPlaceholder");
  if (url) {
    img.src = url;
    img.classList.remove("hidden");
    placeholder.classList.add("hidden");
    img.onerror = () => {
      img.src = FALLBACK_IMAGE;
    };
  } else {
    img.classList.add("hidden");
    placeholder.classList.remove("hidden");
  }
}

async function loadAdminOrders() {
  const container = document.getElementById("adminOrdersList");
  container.innerHTML = `<p class="text-sm text-slate-500">Carregando pedidos...</p>`;
  try {
    const q = query(collection(db, "pedidos"), orderBy("criadoEm", "desc"));
    const snap = await getDocs(q);
    if (snap.empty) {
      container.innerHTML = `<p class="text-sm text-slate-500">Nenhum pedido recebido ainda.</p>`;
      return;
    }

    const statuses = ["Aguardando contato", "Em Impressão 3D", "Em Pintura", "Enviado", "Concluído"];

    container.innerHTML = snap.docs
      .map((d) => {
        const o = d.data();
        const itensHtml = (o.itens || [])
          .map((i) => `<li>• ${i.quantidade}x <strong>${i.nome}</strong> — <em>${i.acabamento}</em></li>`)
          .join("");

        return `
          <div class="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <span class="font-display font-black text-base text-moreira-dark">${o.codigo || d.id}</span>
                <span class="text-xs text-slate-500 ml-2">${o.dataHora || ""}</span>
              </div>
              <div class="flex items-center gap-2">
                <label class="text-xs font-bold text-slate-600">Status:</label>
                <select data-order-id="${d.id}" class="order-status-select px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-moreira-dark">
                  ${statuses
                    .map((st) => `<option value="${st}" ${o.status === st ? "selected" : ""}>${st}</option>`)
                    .join("")}
                </select>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700">
              <div class="space-y-1">
                <p><strong>Cliente:</strong> ${o.cliente?.nome} (CPF: ${o.cliente?.cpf})</p>
                <p><strong>WhatsApp:</strong> ${o.cliente?.whatsapp}</p>
                <p><strong>Endereço:</strong> ${o.cliente?.enderecoCompleto}</p>
                <p><strong>Pagamento:</strong> ${o.formaPagamento} | <strong>Total:</strong> <span class="text-emerald-700 font-bold">${formatBRL(o.valorTotal)}</span></p>
              </div>
              <div>
                <p class="font-bold mb-1">Itens do Pedido:</p>
                <ul class="space-y-1 text-slate-600">${itensHtml}</ul>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    document.querySelectorAll(".order-status-select").forEach((sel) => {
      sel.addEventListener("change", async () => {
        await updateDoc(doc(db, "pedidos", sel.dataset.orderId), { status: sel.value });
      });
    });
  } catch (err) {
    console.error("Erro ao carregar pedidos:", err);
    container.innerHTML = `<p class="text-sm text-rose-600">Erro ao carregar pedidos.</p>`;
  }
}

async function loadAdminQuotes() {
  const container = document.getElementById("adminQuotesList");
  container.innerHTML = `<p class="text-sm text-slate-500">Carregando orçamentos...</p>`;
  try {
    const q = query(collection(db, "orcamentos"), orderBy("criadoEm", "desc"));
    const snap = await getDocs(q);
    if (snap.empty) {
      container.innerHTML = `<p class="text-sm text-slate-500">Nenhuma solicitação de orçamento 3D ainda.</p>`;
      return;
    }

    container.innerHTML = snap.docs
      .map((d) => {
        const orc = d.data();
        const replyMsg = `Olá ${orc.nome}! Recebemos seu pedido de orçamento 3D na *MoreiraArtes* (${orc.referencia} - ${orc.alturaCm}cm em ${orc.material}). Segue nossa cotação:`;
        const waUrl = `https://wa.me/55${String(orc.whatsapp).replace(/\D/g, "")}?text=${encodeURIComponent(replyMsg)}`;

        return `
          <div class="p-5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="space-y-1 text-xs text-slate-700">
              <div class="flex items-center gap-2">
                <span class="font-display font-bold text-sm text-moreira-dark">${orc.nome}</span>
                <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">${orc.material}</span>
                <span class="text-slate-400">${orc.dataHora || ""}</span>
              </div>
              <p><strong>WhatsApp:</strong> ${orc.whatsapp} | <strong>Altura:</strong> ${orc.alturaCm} cm | <strong>Acabamento:</strong> ${orc.acabamento}</p>
              <p class="break-all"><strong>STL / Referência:</strong> ${orc.referencia}</p>
            </div>
            <a href="${waUrl}" target="_blank" rel="noopener noreferrer"
              class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs text-center shrink-0 transition">
              Responder no WhatsApp
            </a>
          </div>
        `;
      })
      .join("");
  } catch (err) {
    console.error("Erro ao carregar orçamentos:", err);
    container.innerHTML = `<p class="text-sm text-rose-600">Erro ao carregar orçamentos.</p>`;
  }
}

// =========================================================================
// 6. INICIALIZAÇÃO DE EVENTOS E MODAIS INSTITUCIONAIS
// =========================================================================
const INFO_CONTENT = {
  prazos: {
    title: "Prazos de Produção 3D & Pintura",
    body: `
      <p>Todas as peças da <strong>MoreiraArtes</strong> são produzidas sob demanda para garantir máxima fidelidade e zero empenamento.</p>
      <ul class="list-disc pl-5 space-y-1">
        <li><strong>Impressão 3D + Cura UV + Primer:</strong> 3 a 5 dias úteis.</li>
        <li><strong>Acabamento Pintado à Mão:</strong> +3 a 5 dias úteis adicionais para sombreamento e verniz protetor.</li>
      </ul>`
  },
  envio: {
    title: "Envio Blindado & Garantia",
    body: `
      <p>Sabemos o cuidado que peças colecionáveis exigem no transporte:</p>
      <ul class="list-disc pl-5 space-y-1">
        <li>Partes delicadas (espadas, efeitos de energia, antenas) são enviadas desmontadas com pinos de encaixe preciso.</li>
        <li>Embalagem com espuma de alta densidade e caixa reforçada dupla face.</li>
        <li><strong>Frete Grátis</strong> automático para compras acima de <strong>R$ 499,00</strong>.</li>
      </ul>`
  },
  tcc: {
    title: "Sobre o Projeto — MoreiraArtes (TCC)",
    body: `
      <p>Aplicação web desenvolvida como Trabalho de Conclusão de Curso (TCC) focada no comércio eletrônico especializado em <strong>Manufatura Aditiva (Impressão 3D)</strong> e <strong>Arte Colecionável</strong>.</p>
      <p><strong>Stack Tecnológica:</strong> HTML5, Tailwind CSS, JavaScript ES Modules, API ViaCEP, Integração WhatsApp Business e Google Firebase (Cloud Firestore & Firebase Authentication).</p>`
  }
};

document.addEventListener("DOMContentLoaded", () => {
  // Botão flutuante WhatsApp
  const generalWa = "Olá MoreiraArtes! Vim pelo site e gostaria de tirar uma dúvida.";
  document.getElementById("floatingWhatsappBtn").href =
    `https://wa.me/${WHATSAPP_LOJA}?text=${encodeURIComponent(generalWa)}`;

  // Carrega produtos uma única vez e renderiza carrinho local
  loadProductsOnce();
  renderCart();

  // Busca em tempo real (Desktop e Mobile)
  const handleSearch = (e) => {
    searchQuery = e.target.value;
    renderProducts();
  };
  document.getElementById("searchInput").addEventListener("input", handleSearch);
  document.getElementById("searchInputMobile").addEventListener("input", handleSearch);

  // Filtro de Categorias
  document.querySelectorAll(".cat-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".cat-btn").forEach((b) => {
        b.classList.remove("bg-moreira-dark", "text-white", "font-bold");
        b.classList.add("bg-white", "border", "border-slate-200", "text-slate-700", "font-semibold");
      });
      btn.classList.remove("bg-white", "border", "border-slate-200", "text-slate-700", "font-semibold");
      btn.classList.add("bg-moreira-dark", "text-white", "font-bold");
      activeCategory = btn.dataset.cat;
      renderProducts();
    });
  });

  // Modal de Produto
  document.getElementById("btnCloseProductModal").addEventListener("click", closeProductModal);
  document.getElementById("btnModalAddToCart").addEventListener("click", () => {
    if (!selectedProductModal) return;
    const finish = document.querySelector('input[name="productFinish"]:checked').value;
    addToCart(selectedProductModal, finish);
  });

  // Carrinho Lateral
  document.getElementById("btnOpenCart").addEventListener("click", openCartDrawer);
  document.getElementById("btnCloseCart").addEventListener("click", closeCartDrawer);
  document.getElementById("cartDrawerBackdrop").addEventListener("click", closeCartDrawer);

  document.getElementById("cartCepInput").addEventListener("input", (e) => {
    e.target.value = maskCEP(e.target.value);
  });

  document.getElementById("btnCalcShipping").addEventListener("click", () => {
    const cep = document.getElementById("cartCepInput").value.replace(/\D/g, "");
    const resultEl = document.getElementById("cartShippingResult");
    if (cep.length !== 8) {
      resultEl.textContent = "Digite um CEP válido com 8 dígitos.";
      return;
    }
    const { isFreeShipping } = getCartTotals();
    simulatedShippingCost = cep.startsWith("85") ? 18.9 : 34.9;
    resultEl.textContent = isFreeShipping
      ? "Frete Grátis aplicado para seu CEP (Prazo: 4 a 7 dias úteis)"
      : `PAC / Transportadora: ${formatBRL(simulatedShippingCost)} (Prazo: 4 a 8 dias úteis)`;
    renderCart();
  });

  // Checkout Modal
  document.getElementById("btnProceedCheckout").addEventListener("click", () => {
    closeCartDrawer();
    const { total } = getCartTotals();
    document.getElementById("chkFinalTotal").textContent = formatBRL(total * 0.95); // PIX padrão
    const modal = document.getElementById("checkoutModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  });

  document.getElementById("btnCloseCheckoutModal").addEventListener("click", () => {
    document.getElementById("checkoutModal").classList.add("hidden");
    document.getElementById("checkoutModal").classList.remove("flex");
  });

  document.getElementById("chkPagamento").addEventListener("change", (e) => {
    const { total } = getCartTotals();
    const val = e.target.value.includes("PIX") ? total * 0.95 : total;
    document.getElementById("chkFinalTotal").textContent = formatBRL(val);
  });

  // Máscaras e ViaCEP no Checkout
  document.getElementById("chkCpf").addEventListener("input", (e) => (e.target.value = maskCPF(e.target.value)));
  document.getElementById("chkWhatsapp").addEventListener("input", (e) => (e.target.value = maskPhone(e.target.value)));
  document.getElementById("chkCep").addEventListener("input", (e) => {
    e.target.value = maskCEP(e.target.value);
    if (e.target.value.replace(/\D/g, "").length === 8) fetchAddressByCEP(e.target.value);
  });
  document.getElementById("checkoutForm").addEventListener("submit", handleCheckoutSubmit);

  // Orçamento 3D Personalizado
  document.getElementById("quoteWhatsapp").addEventListener("input", (e) => (e.target.value = maskPhone(e.target.value)));
  document.getElementById("customQuoteForm").addEventListener("submit", handleQuoteSubmit);

  // Admin Auth & Dashboard
  document.getElementById("btnOpenAdminHeader").addEventListener("click", openAdminArea);
  document.getElementById("btnOpenAdminFooter").addEventListener("click", openAdminArea);
  document.getElementById("btnCloseAdminLogin").addEventListener("click", () => {
    document.getElementById("adminLoginModal").classList.add("hidden");
    document.getElementById("adminLoginModal").classList.remove("flex");
  });

  document.getElementById("adminLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("adminEmail").value.trim();
    const pass = document.getElementById("adminPassword").value;
    const errEl = document.getElementById("adminLoginError");
    try {
      await signInWithEmailAndPassword(auth, email, pass);
      errEl.classList.add("hidden");
      openAdminDashboard();
    } catch (err) {
      errEl.textContent = "Credenciais inválidas ou usuário não cadastrado no Firebase Auth.";
      errEl.classList.remove("hidden");
    }
  });

  document.getElementById("btnAdminLogout").addEventListener("click", async () => {
    await signOut(auth);
    document.getElementById("adminDashboardModal").classList.add("hidden");
    document.getElementById("adminDashboardModal").classList.remove("flex");
  });

  document.getElementById("btnCloseAdminDash").addEventListener("click", () => {
    document.getElementById("adminDashboardModal").classList.add("hidden");
    document.getElementById("adminDashboardModal").classList.remove("flex");
  });

  // Abas do Admin
  document.querySelectorAll(".admin-tab-btn").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab-btn").forEach((b) => {
        b.classList.remove("bg-white", "text-moreira-dark", "font-bold", "border-t", "border-x", "border-slate-200");
        b.classList.add("text-slate-600", "font-semibold");
      });
      tabBtn.classList.add("bg-white", "text-moreira-dark", "font-bold", "border-t", "border-x", "border-slate-200");
      tabBtn.classList.remove("text-slate-600", "font-semibold");

      document.querySelectorAll(".admin-tab-content").forEach((c) => c.classList.add("hidden"));
      document.getElementById(tabBtn.dataset.tab).classList.remove("hidden");
    });
  });

  // Form Admin CRUD Produtos
 document.getElementById("prodImagemFile").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxWidth = 650;
        const scale = Math.min(1, maxWidth / img.width);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;

        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.82);
        document.getElementById("prodImagem").value = compressedDataUrl;
        updateImagePreview(compressedDataUrl);
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });
  document.getElementById("prodImagem").addEventListener("input", (e) => updateImagePreview(e.target.value.trim()));
  document.getElementById("adminProductForm").addEventListener("submit", handleAdminSaveProduct);
  document.getElementById("btnCancelEditProd").addEventListener("click", resetAdminProductForm);
  document.getElementById("btnRefreshOrders").addEventListener("click", loadAdminOrders);
  document.getElementById("btnRefreshQuotes").addEventListener("click", loadAdminQuotes);

  // Modais Institucionais do Rodapé
  document.querySelectorAll(".info-modal-trigger").forEach((btn) => {
    btn.addEventListener("click", () => {
      const info = INFO_CONTENT[btn.dataset.info];
      if (!info) return;
      document.getElementById("infoModalTitle").textContent = info.title;
      document.getElementById("infoModalBody").innerHTML = info.body;
      const modal = document.getElementById("infoModal");
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    });
  });

  document.getElementById("btnCloseInfoModal").addEventListener("click", () => {
    document.getElementById("infoModal").classList.add("hidden");
    document.getElementById("infoModal").classList.remove("flex");
  });

  onAuthStateChanged(auth, (user) => {
    if (user) {
      document.getElementById("adminUserEmailBadge").textContent = `Logado como: ${user.email}`;
    }
  });
});

// =========================================================================
// CARROSSEL DO TOPO (IDENTIDADE MA 3D + DESTAQUES + ESPAÇO PARCEIROS)
// =========================================================================
(function initHeroCarousel() {
  const slides = document.querySelectorAll(".hero-slide");
  const dots = document.querySelectorAll(".hero-dot");
  if (!slides.length) return;

  let current = 0;

  function showSlide(index) {
    current = index;
    slides.forEach((slide, i) => {
      if (i === current) {
        slide.classList.remove("hidden");
        slide.classList.add("flex");
      } else {
        slide.classList.add("hidden");
        slide.classList.remove("flex");
      }
    });

    dots.forEach((dot, i) => {
      if (i === current) {
        dot.classList.remove("w-2", "bg-white/30");
        dot.classList.add("w-6", "bg-moreira-accent");
      } else {
        dot.classList.remove("w-6", "bg-moreira-accent");
        dot.classList.add("w-2", "bg-white/30");
      }
    });
  }

  dots.forEach((dot) => {
    dot.addEventListener("click", () => showSlide(Number(dot.dataset.slide)));
  });

  setInterval(() => {
    showSlide((current + 1) % slides.length);
  }, 5000);
})();

// =========================================================================
// GERENCIAMENTO DE PARCEIRO / BANNER NO CARROSSEL (FIRESTORE)
// =========================================================================
let activePartnerDocId = null;

function applyPartnerToCarousel(data) {
  const tagEl = document.getElementById("partnerSlideTag");
  const imgEl = document.getElementById("partnerSlideImg");
  const titleEl = document.getElementById("partnerSlideTitle");
  const descEl = document.getElementById("partnerSlideDesc");
  const linkEl = document.getElementById("partnerSlideLink");
  if (!titleEl || !linkEl) return;

  if (data && data.titulo) {
    if (tagEl) tagEl.textContent = data.tag || "Parceiro Oficial";
    titleEl.textContent = data.titulo;
    if (descEl) descEl.textContent = data.descricao || "";
    linkEl.textContent = data.textoBotao || "Conhecer Parceiro";
    linkEl.href = data.url || "#orcamento-3d";
    linkEl.target = data.url && data.url.startsWith("http") ? "_blank" : "_self";
    linkEl.rel = "noopener noreferrer";

    if (imgEl && data.imagemUrl) {
      imgEl.src = data.imagemUrl;
      imgEl.classList.remove("hidden");
      if (descEl) descEl.classList.add("hidden");
    } else if (imgEl) {
      imgEl.classList.add("hidden");
      if (descEl) descEl.classList.remove("hidden");
    }
  } else {
    if (tagEl) tagEl.textContent = "Espaço Parceiro";
    titleEl.textContent = "Sua marca geek ou estúdio aqui";
    if (descEl) {
      descEl.textContent = "Espaço reservado para lojas parceiras de colecionáveis, insumos 3D, eventos e cultura pop.";
      descEl.classList.remove("hidden");
    }
    if (imgEl) imgEl.classList.add("hidden");
    linkEl.textContent = "Seja um Parceiro";
    linkEl.href = "#orcamento-3d";
    linkEl.target = "_self";
  }
}

async function loadPartnerBanner() {
  try {
    const snap = await getDocs(collection(db, "parceiros"));
    if (!snap.empty) {
      const firstDoc = snap.docs[0];
      activePartnerDocId = firstDoc.id;
      const data = firstDoc.data();
      applyPartnerToCarousel(data);

      if (document.getElementById("partnerTitle")) {
        document.getElementById("partnerTag").value = data.tag || "Parceiro Oficial";
        document.getElementById("partnerBtnText").value = data.textoBotao || "Conhecer Loja";
        document.getElementById("partnerTitle").value = data.titulo || "";
        document.getElementById("partnerDesc").value = data.descricao || "";
        document.getElementById("partnerUrl").value = data.url || "";
        document.getElementById("partnerImageUrl").value = data.imagemUrl || "";
      }
    } else {
      activePartnerDocId = null;
      applyPartnerToCarousel(null);
    }
  } catch (err) {
    console.warn("Aviso ao carregar parceiro:", err);
  }
}

const partnerForm = document.getElementById("adminPartnerForm");
if (partnerForm) {
  partnerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      tag: document.getElementById("partnerTag").value.trim(),
      textoBotao: document.getElementById("partnerBtnText").value.trim(),
      titulo: document.getElementById("partnerTitle").value.trim(),
      descricao: document.getElementById("partnerDesc").value.trim(),
      url: document.getElementById("partnerUrl").value.trim(),
      imagemUrl: document.getElementById("partnerImageUrl").value.trim(),
      updatedAt: serverTimestamp()
    };

    try {
      if (activePartnerDocId) {
        await updateDoc(doc(db, "parceiros", activePartnerDocId), payload);
      } else {
        const ref = await addDoc(collection(db, "parceiros"), payload);
        activePartnerDocId = ref.id;
      }
      applyPartnerToCarousel(payload);
      alert("Anúncio de parceiro publicado no topo do site com sucesso!");
    } catch (err) {
      console.error(err);
      alert("Erro ao salvar parceiro. Verifique as regras do Firestore para a coleção 'parceiros'.");
    }
  });
}

const btnResetPartner = document.getElementById("btnResetPartner");
if (btnResetPartner) {
  btnResetPartner.addEventListener("click", async () => {
    if (!confirm("Deseja remover o anúncio atual e voltar para o card padrão 'Seja um Parceiro'?")) return;
    try {
      if (activePartnerDocId) {
        await deleteDoc(doc(db, "parceiros", activePartnerDocId));
        activePartnerDocId = null;
      }
      partnerForm?.reset();
      applyPartnerToCarousel(null);
      alert("Espaço restaurado para o padrão!");
    } catch (err) {
      console.error(err);
      alert("Erro ao restaurar padrão.");
    }
  });
}

// Carrega o parceiro ao abrir o site
loadPartnerBanner();