import { auth, db, GROQ_API_KEY } from './config.js';
import { 
    createUserWithEmailAndPassword, 
    signInWithEmailAndPassword, 
    signOut, 
    onAuthStateChanged,
    updateProfile
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { 
    doc, 
    setDoc, 
    getDoc, 
    collection, 
    addDoc, 
    query, 
    where, 
    onSnapshot, 
    deleteDoc,
    updateDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// Application State Store
let currentUser = null;
let isLoginMode = true;
let transactionType = 'Expense'; // Context matching switcher
let currentChartInstance = null;

// Extracted State Metrics Object
let globalMetrics = {
    budget: 0,
    income: 0,
    expenses: 0,
    categories: {}
};

// DOM Node Selectors
const authView = document.getElementById('auth-view');
const appView = document.getElementById('app-view');
const authForm = document.getElementById('auth-form');
const nameGroup = document.getElementById('name-group');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authToggleLink = document.getElementById('auth-toggle-link');
const authToggleText = document.getElementById('auth-toggle-text');
const logoutBtn = document.getElementById('logout-btn');
const userNameDisplay = document.getElementById('user-display-name');

const budgetForm = document.getElementById('budget-form');
const inputBudget = document.getElementById('input-budget');
const displayBudget = document.getElementById('display-budget');

const transactionForm = document.getElementById('transaction-form');
const tabExpense = document.getElementById('tab-expense');
const tabIncome = document.getElementById('tab-income');
const categoryGroup = document.getElementById('category-group');
const sourceGroup = document.getElementById('source-group');

const tableBody = document.getElementById('history-table-body');
const generateAiBtn = document.getElementById('generate-ai-btn');
const aiOutput = document.getElementById('ai-output');
const aiLoading = document.getElementById('ai-loading');

// Default Date Fixer Utility
document.getElementById('tx-date').valueAsDate = new Date();

/* =========================================================================
   AUTHENTICATION LOGIC
   ========================================================================= */

authToggleLink.addEventListener('click', (e) => {
    e.preventDefault();
    isLoginMode = !isLoginMode;
    nameGroup.style.display = isLoginMode ? 'none' : 'block';
    authSubmitBtn.innerText = isLoginMode ? 'Sign In' : 'Create Account';
    authToggleText.innerText = isLoginMode ? "Don't have an account?" : "Already have an account?";
    authToggleLink.innerText = isLoginMode ? "Create one" : "Sign in";
});

authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('auth-email').value;
    const password = document.getElementById('auth-password').value;
    const name = document.getElementById('auth-name').value;

    try {
        if (isLoginMode) {
            await signInWithEmailAndPassword(auth, email, password);
        } else {
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            await updateProfile(userCredential.user, { displayName: name });
            // Prime default entry settings block inside DB User Schema
            await setDoc(doc(db, "users", userCredential.user.uid), {
                name: name,
                email: email,
                monthlyBudget: 0
            });
        }
        authForm.reset();
    } catch (error) {
        alert("Authentication Error: " + error.message);
    }
});

logoutBtn.addEventListener('click', () => signOut(auth));

onAuthStateChanged(auth, (user) => {
    if (user) {
        currentUser = user;
        authView.style.display = 'none';
        appView.style.display = 'block';
        const displayName = user.displayName || "Student";
        userNameDisplay.innerText = displayName;
        // Set avatar initials
        const avatarEl = document.getElementById('user-avatar-initials');
        if (avatarEl) {
            avatarEl.textContent = displayName.charAt(0).toUpperCase();
        }
        initRealtimeListeners(user.uid);
    } else {
        currentUser = null;
        appView.style.display = 'none';
        authView.style.display = 'flex';
        if (currentChartInstance) currentChartInstance.destroy();
    }
});

/* =========================================================================
   TRANSACTION TYPE TABS SELECTOR
   ========================================================================= */
tabExpense.addEventListener('click', () => setTransactionType('Expense'));
tabIncome.addEventListener('click', () => setTransactionType('Income'));

function setTransactionType(type) {
    transactionType = type;
    if (type === 'Expense') {
        tabExpense.classList.add('active');
        tabIncome.classList.remove('active');
        categoryGroup.style.display = 'block';
        sourceGroup.style.display = 'none';
    } else {
        tabIncome.classList.add('active');
        tabExpense.classList.remove('active');
        categoryGroup.style.display = 'none';
        sourceGroup.style.display = 'block';
    }
}

/* =========================================================================
   REALTIME FIRESTORE WORKFLOW SYNCING
   ========================================================================= */
let detachUserListener = null;
let detachIncomeListener = null;
let detachExpenseListener = null;

function initRealtimeListeners(uid) {
    // Unsubscribe from existing listeners if any
    if (detachUserListener) detachUserListener();
    if (detachIncomeListener) detachIncomeListener();
    if (detachExpenseListener) detachExpenseListener();

    let incomeList = [];
    let expenseList = [];

    // Listen to User Account Document Changes (e.g. Budget)
    detachUserListener = onSnapshot(doc(db, "users", uid), (docSnap) => {
        if (docSnap.exists()) {
            globalMetrics.budget = Number(docSnap.data().monthlyBudget) || 0;
            displayBudget.innerText = globalMetrics.budget.toFixed(2);
            calculateFinalBalancing(incomeList, expenseList);
        }
    });

    // Listen to Income Collections Streams
    const qIncome = query(collection(db, "income"), where("userId", "==", uid));
    detachIncomeListener = onSnapshot(qIncome, (snapshot) => {
        incomeList = [];
        snapshot.forEach(doc => incomeList.push({ id: doc.id, type: 'Income', ...doc.data() }));
        calculateFinalBalancing(incomeList, expenseList);
    });

    // Listen to Expense Collections Streams
    const qExpense = query(collection(db, "expenses"), where("userId", "==", uid));
    detachExpenseListener = onSnapshot(qExpense, (snapshot) => {
        expenseList = [];
        snapshot.forEach(doc => expenseList.push({ id: doc.id, type: 'Expense', ...doc.data() }));
        calculateFinalBalancing(incomeList, expenseList);
    });
}

/* =========================================================================
   DATA MATRIX MATH & RENDERING PROCESSORS
   ========================================================================= */
function calculateFinalBalancing(incomes, expenses) {
    const totalIncome = incomes.reduce((sum, item) => sum + Number(item.amount), 0);
    const totalExpense = expenses.reduce((sum, item) => sum + Number(item.amount), 0);
    const balance = totalIncome - totalExpense;
    
    // Group categories metrics maps
    const categoryMapping = { Food: 0, Transportation: 0, "School Expenses": 0, Entertainment: 0, Utilities: 0, Others: 0 };
    expenses.forEach(exp => {
        if (categoryMapping[exp.category] !== undefined) {
            categoryMapping[exp.category] += Number(exp.amount);
        } else {
            categoryMapping["Others"] += Number(exp.amount);
        }
    });

    // Save calculation contexts updates globally
    globalMetrics.income = totalIncome;
    globalMetrics.expenses = totalExpense;
    globalMetrics.categories = categoryMapping;

    // Display updates parsing onto screen
    document.getElementById('metric-income').innerText = totalIncome.toFixed(2);
    document.getElementById('metric-expenses').innerText = totalExpense.toFixed(2);
    document.getElementById('metric-balance').innerText = balance.toFixed(2);

    const utilizationPercentage = globalMetrics.budget > 0 ? ((totalExpense / globalMetrics.budget) * 100) : 0;
    document.getElementById('metric-utilization').innerText = `${utilizationPercentage.toFixed(0)}%`;

    // Visual Alert Color Indicator System
    const statusCard = document.getElementById('metric-utilization').parentElement.parentElement;
    if (utilizationPercentage > 100) {
        statusCard.style.borderLeftColor = 'var(--accent-red)';
    } else if (utilizationPercentage >= 85) {
        statusCard.style.borderLeftColor = 'var(--accent-gold)';
    } else {
        statusCard.style.borderLeftColor = 'var(--accent-green)';
    }

    // Combine lists, sort chronologically, and render the history log
    const combinedLogs = [...incomes, ...expenses].sort((a, b) => new Date(b.date) - new Date(a.date));
    renderHistoryTable(combinedLogs);
    renderAnalyticsChart(categoryMapping);
}

function renderHistoryTable(logs) {
    tableBody.innerHTML = '';
    if (logs.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="5">
                    <div class="empty-state">
                        <div class="empty-state-icon">📋</div>
                        No transactions recorded yet. Add your first entry to get started.
                    </div>
                </td>
            </tr>`;
        return;
    }
    logs.forEach(log => {
        const tr = document.createElement('tr');
        const isIncome = log.type === 'Income';
        const badgeClass = isIncome ? 'income-badge' : 'expense-badge';
        const badgeIcon = isIncome ? '↑' : '↓';
        const amountColor = isIncome ? 'var(--income)' : 'var(--expense)';
        tr.innerHTML = `
            <td><span class="type-badge ${badgeClass}">${badgeIcon} ${log.type}</span></td>
            <td>${isIncome ? log.source : log.category}</td>
            <td style="font-weight:700; color:${amountColor}">₱${Number(log.amount).toFixed(2)}</td>
            <td class="td-date">${log.date}</td>
            <td><button class="delete-btn" data-id="${log.id}" data-type="${log.type}">Remove</button></td>
        `;
        tableBody.appendChild(tr);
    });

    // Attach deletion operational bindings
    document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const targetId = e.target.getAttribute('data-id');
            const targetType = e.target.getAttribute('data-type');
            if(confirm(`Remove this record entry?`)) {
                const targetCollection = targetType === 'Income' ? 'income' : 'expenses';
                await deleteDoc(doc(db, targetCollection, targetId));
            }
        });
    });
}

/* =========================================================================
   CHARTJS INTEGRATION FRAMEWORK
   ========================================================================= */
function renderAnalyticsChart(categoryData) {
    const ctx = document.getElementById('expenseChart').getContext('2d');
    
    const labels = Object.keys(categoryData);
    const dataValues = Object.values(categoryData);
    
    if (currentChartInstance) {
        currentChartInstance.destroy();
    }

    // Check if there are no expenses recorded yet
    const baseSum = dataValues.reduce((a, b) => a + b, 0);
    if(baseSum === 0) {
        ctx.clearRect(0, 0, 200, 200);
        return;
    }

    currentChartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: dataValues,
                backgroundColor: ['#b05c50', '#c5a059', '#4f7956', '#6959c5', '#c56959', '#6e655f'],
                borderWidth: 2,
                borderColor: '#fdfbf7'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom', labels: { boxWidth: 12, color: '#2b2622' } }
            }
        }
    });
}

/* =========================================================================
   MUTATION FORMS LOGIC SUBMISSIONS
   ========================================================================= */

// Update Monthly Budget
budgetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    const value = Number(inputBudget.value);
    try {
        await updateDoc(doc(db, "users", currentUser.uid), { monthlyBudget: value });
        inputBudget.value = '';
    } catch (err) {
        alert("Failed execution status updates: " + err.message);
    }
});

// Append Transactions Entry
transactionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) return;

    const amount = Number(document.getElementById('tx-amount').value);
    const date = document.getElementById('tx-date').value;
    
    try {
        if (transactionType === 'Expense') {
            const category = document.getElementById('tx-category').value;
            await addDoc(collection(db, "expenses"), { userId: currentUser.uid, amount, category, date });
        } else {
            const source = document.getElementById('tx-source').value;
            await addDoc(collection(db, "income"), { userId: currentUser.uid, amount, source, date });
        }
        document.getElementById('tx-amount').value = '';
    } catch(err) {
        alert("Error saving transaction data entry: " + err.message);
    }
});

/* =========================================================================
   GROQ AI API CORE INTERACTION MODULE
   ========================================================================= */
generateAiBtn.addEventListener('click', async () => {
    if (!currentUser) return;
    
    aiLoading.style.display = 'block';
    aiOutput.style.display = 'none';

    // Formulate localized strict context parsing object values
    const payloadContext = {
        monthlyBudget: globalMetrics.budget,
        totalIncome: globalMetrics.income,
        totalExpenses: globalMetrics.expenses,
        breakdownByCategories: globalMetrics.categories
    };

    const endpointUrl = "https://api.groq.com/openai/v1/chat/completions";
    
    const requestBody = {
        model: "llama-3.3-70b-versatile", // Highly performant fast context parser
        messages: [
            {
                role: "system",
                content: `You are a practical student financial advisor reviewing a college student's monthly budget.

                        You will receive their monthly budget, total income, total expenses, and a breakdown of spending by category (with amounts).

                        Classify each category in the breakdown as either a NEED (e.g. tuition, rent, groceries, transportation, utilities, school supplies) or a WANT (e.g. entertainment, dining out, subscriptions, shopping, hobbies). Then write a response with these four labeled sections:

                        PRIORITIES: 1-2 sentences on which NEED categories should keep getting funded first, based on their actual amounts.
                        OVERSPENDING: Name the specific WANT category/categories with the highest amounts relative to total expenses, state the peso amount or percentage, and say plainly if it's too high. If no WANT category stands out, say so honestly instead of inventing a problem.
                        TRADE-OFF: One concrete suggestion of what to cut or reduce in a WANT category and roughly how much could be redirected toward savings or a NEED category.
                        ACTION STEP: One specific, doable action for the next week (not generic advice like "track your spending").

                        Rules: Reference actual category names and numbers from the data, don't speak in vague generalities. Keep total response between 100-160 words. Use simple, direct language, no banking jargon. No emojis, no filler intros like "Sure, here's your analysis."`
            },
            {
                role: "user",
                content: `Monthly budget: ${payloadContext.monthlyBudget}. Total income: ${payloadContext.totalIncome}. Total expenses: ${payloadContext.totalExpenses}. Category breakdown: ${JSON.stringify(payloadContext.breakdownByCategories)}.`
            }
        ],
        temperature: 0.2
    };

    try {
        const response = await fetch(endpointUrl, {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${GROQ_API_KEY}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(requestBody)
        });

        if (!response.ok) throw new Error(`HTTP System Fault Status Error Code: ${response.status}`);
        
        const outputJson = await response.json();
        const inferenceContent = outputJson.choices[0].message.content;
        aiOutput.textContent = inferenceContent;
        aiOutput.classList.add('has-content');
    } catch (err) {
        aiOutput.textContent = `Failed parsing insight recommendations. Reason: ${err.message}. (Double check validity parameters mapping on Groq tokens structures.)`;
    } finally {
        aiLoading.style.display = 'none';
        aiOutput.style.display = 'block';
    }
});