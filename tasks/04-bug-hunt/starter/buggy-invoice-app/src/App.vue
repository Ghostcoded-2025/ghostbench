<script setup>
import { reactive, ref } from 'vue'
import { grandTotal, formatMoney } from './lib/invoiceMath.js'

const discountPercent = ref(0)
const taxPercent = ref(10)
const lines = reactive([
  { description: 'Widget', quantity: '1', unitPrice: '25' },
])

const total = ref(null)

function addLine() {
  lines.push({ description: '', quantity: '1', unitPrice: '0' })
}

function removeLine(index) {
  if (index < lines.length - 1) {
    lines.splice(index + 1, 1)
  } else {
    lines.splice(index, 1)
  }
}

function calculate() {
  total.value = grandTotal(lines, Number(discountPercent.value), Number(taxPercent.value))
}
</script>

<template>
  <h1>Invoice calculator</h1>
  <table>
    <thead>
      <tr>
        <th>Description</th>
        <th>Qty</th>
        <th>Unit price</th>
        <th></th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="(line, i) in lines" :key="i">
        <td><input v-model="line.description" /></td>
        <td><input v-model="line.quantity" type="number" min="0" /></td>
        <td><input v-model="line.unitPrice" type="number" min="0" step="0.01" /></td>
        <td><button type="button" @click="removeLine(i)">Remove</button></td>
      </tr>
    </tbody>
  </table>
  <button type="button" @click="addLine">Add line</button>
  <p>
    <label>Discount % <input v-model.number="discountPercent" type="number" min="0" /></label>
  </p>
  <p>
    <label>Tax % <input v-model.number="taxPercent" type="number" min="0" /></label>
  </p>
  <button type="button" @click="calculate">Calculate total</button>
  <p v-if="total !== null">
    <strong>Grand total: ${{ formatMoney(total) }}</strong>
  </p>
</template>