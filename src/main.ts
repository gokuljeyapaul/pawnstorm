import copy from './copy.json';

const app = document.getElementById('app')!;
const h1 = document.createElement('h1');
h1.textContent = copy.app.name;
const p = document.createElement('p');
p.textContent = copy.app.promise;
const soon = document.createElement('p');
soon.textContent = copy.home.soon;
app.append(h1, p, soon);
