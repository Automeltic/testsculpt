const path = require('path');
const fs = require('fs');

function reverse(str) {
  return str.split('').reverse().join('');
}

function count(arr) {
  return arr.length;
}

module.exports = { reverse, count };