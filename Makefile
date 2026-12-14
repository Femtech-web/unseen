# Unseen (codename BLACKOPS). Every command runs offline except the *-sepolia ones.
#   make test           rules unit tests, gas drip limits, Getaway replay notes, the public hunt page, and contracts on the FHEVM mock (parity, confidentiality, adversarial, cost)
#   make sim            skill-vs-luck balance over simulated hunts → docs/results/balance-district-1.json
#   make skill          reference players from random to careful, all three levels and Getaway → docs/results/skill-<date>.json
#   make key            generate the Sepolia deployer key into .secrets/ (prints the address to fund)
#   make deploy-sepolia deploy HuntArena + GlassArena → deployments/sepolia.json
#   make bench-sepolia  play live hunts and time every wait → docs/results/sepolia-latency-*.json

SHELL := /bin/bash
HUNTS ?= 5

.PHONY: install build format test test-rules test-drip test-replay test-hunt-page test-contracts sim skill key deploy-sepolia bench-sepolia examine attack-sepolia

install:
	pnpm install

build:
	pnpm --filter @blackops/rules build
	cd contracts/evm && npx hardhat compile

format:
	npx prettier --write "apps/web/src/**/*.{ts,tsx,css}" "apps/web/next.config.ts" "packages/rules/{src,test}/*.ts" "scripts/sim/*.ts"

test: build test-rules test-drip test-replay test-hunt-page test-contracts

test-rules:
	pnpm --filter @blackops/rules test

test-drip:
	pnpm --filter @blackops/scripts test-drip

test-replay:
	pnpm --filter @blackops/scripts test-replay

test-hunt-page:
	pnpm --filter @blackops/scripts test-hunt-page

test-contracts:
	cd contracts/evm && npx hardhat test

sim:
	pnpm --filter @blackops/scripts sim --hunts 3000 --seed 1 --out ../docs/results/balance-district-1.json

skill:
	pnpm --filter @blackops/scripts skill --hunts 2000 --seed 1 --out ../docs/results/skill-$$(date +%F).json

key:
	node scripts/keys/gen-key.mjs .secrets/sepolia-deployer.key

deploy-sepolia: build
	cd contracts/evm && npx hardhat run scripts/deploy.ts --network sepolia

bench-sepolia: build
	cd contracts/evm && HUNTS=$(HUNTS) npx hardhat run scripts/bench-sepolia.ts --network sepolia

examine:
	node examiner/examine.mjs --all --json docs/results/examiner-$$(date +%F).json
	node examiner/getaway.mjs --all --json docs/results/examiner-getaway-$$(date +%F).json

attack-sepolia: build
	cd contracts/evm && npx hardhat run scripts/attack-sepolia.ts --network sepolia
