import assert from 'node:assert/strict'
import {readProducts} from './product-csv.js'
const csv="﻿Barcode,Product Name,Category,Selling Unit,Selling Price (LKR),Regular Price (LKR),Cost Price (LKR),Minimum Stock,Synced Stock on Hand,Active,Has Product Photo,Updated At (UTC),Product ID\r\n001,\"Tea, \"\"green\"\"\",Tea,Each,\"1,000.00\",1200,900,2,15,Yes,No,,a\n001,b,Tea,kg,2,3,1,2,2,No,No,,b\n004,c,Tea,kg,2,3,1,2,2.125,No,No,,c"
const result=readProducts(csv,[])
assert.equal(result.products.length,2)
assert.equal(result.products[0].barcode,'001')
assert.equal(result.products[0].price,1000)
assert.equal(result.products[1].qty,2.125)
assert.equal(result.products[1].disabled,true)
assert.equal(result.issues.length,1)
assert.equal(readProducts(csv,result.products).products.length,0)
assert.throws(()=>readProducts(csv+'"',[]))
assert.equal(readProducts(csv.replace('2.125','-1'),[]).products.length,1)
