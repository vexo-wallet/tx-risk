/**
 * Captured 2026-10-29 from the public apps swap.cow.fi, 1inch.com and app.velora.xyz with a read-only fake wallet; the
 * signer, its CoW Shed account and their occurrences in call data replaced by the tests' OWNER (the public first address of
 * the standard BIP-39 test vector, "abandon … about") and its own 2.1.0 CoW Shed account. Everything else byte for byte.
 */

export type CapturedRequest = Readonly<{ origin: string; chainId: number; typedData: Readonly<Record<string, unknown>> }>

export const REAL_PAYLOADS = {
  "cowNearIntentsOrder": {
    "origin": "https://swap.cow.fi",
    "chainId": 42161,
    "typedData": {
      "domain": {
        "name": "Gnosis Protocol",
        "version": "v2",
        "chainId": 42161,
        "verifyingContract": "0x9008d19f58aabd9ed0d60971565aa8510560ab41"
      },
      "message": {
        "sellToken": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "buyToken": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "sellAmount": "100000000",
        "buyAmount": "99974387",
        "validTo": 1793265194,
        "kind": "sell",
        "partiallyFillable": false,
        "appData": "0xdadff606ccf56f0ab5b541ec3794a1afc9e8ed3a787a3af998c29d9810499968",
        "receiver": "0x1ae6c6c1383dfc7703fe3b5cfa6f63c09e1f0051",
        "feeAmount": "0",
        "sellTokenBalance": "erc20",
        "buyTokenBalance": "erc20"
      },
      "primaryType": "Order",
      "types": {
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ],
        "Order": [
          {
            "name": "sellToken",
            "type": "address"
          },
          {
            "name": "buyToken",
            "type": "address"
          },
          {
            "name": "receiver",
            "type": "address"
          },
          {
            "name": "sellAmount",
            "type": "uint256"
          },
          {
            "name": "buyAmount",
            "type": "uint256"
          },
          {
            "name": "validTo",
            "type": "uint32"
          },
          {
            "name": "appData",
            "type": "bytes32"
          },
          {
            "name": "feeAmount",
            "type": "uint256"
          },
          {
            "name": "kind",
            "type": "string"
          },
          {
            "name": "partiallyFillable",
            "type": "bool"
          },
          {
            "name": "sellTokenBalance",
            "type": "string"
          },
          {
            "name": "buyTokenBalance",
            "type": "string"
          }
        ]
      }
    }
  },
  "cowBungeeHooks": {
    "origin": "https://swap.cow.fi",
    "chainId": 42161,
    "typedData": {
      "domain": {
        "name": "COWShed",
        "version": "2.1.0",
        "chainId": 42161,
        "verifyingContract": "0xc41803799fe6bd66ff9f2e586ce464e8f2b7bdf5"
      },
      "message": {
        "calls": [
          {
            "target": "0xD06a673fe1fa27B1b9E5BA0be980AB15Dbce85cc",
            "value": "0",
            "callData": "0x8862a4b0000000000000000000000000af88d065e77c8cc2239327c5edb3a432268e58310000000000000000000000000000000000000000000000000000000005f57aa4000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000800000000000000000000000000000000000000000000000000000000000000324000001afcc54d2240000000000000000000000000000000000000000000000000000000005f57aa4000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001200000000000000000000000000000000000000000000000000000000000000180000000000000000000000000000000000000000000000000000000000000000a00000000000000000000000000000000000000000000000000000000000001e0000000000000000000000000000000000000000000000000000000000000283600000000000000000000000000000000000000000000000000000000000000060000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000272000000000000000000000000000000000000000000000000000000000000002400000000000000000000000000000000000000000000000000000000000000002000000000000000000000000c41803799fe6bd66ff9f2e586ce464e8f2b7bdf50000000000000000000000009858effd232b4033e47d90003d41ec34ecaeda940000000000000000000000000000000000000000000000000000000000000002000000000000000000000000af88d065e77c8cc2239327c5edb3a432268e58310000000000000000000000000b2c639c533813f4aa9d7837caf62653d097ff850000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000006ae30767000000000000000000000000000000000000000000000000000000006ae3151d0000000000000000000000000000000000000000000000000000000000000000d00dfeeddeadbeef765753be7f7a64d5509974b0d678e1e3149b02f400000000000000000000000000000000000000000000000000000000000000080000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
            "allowFailure": false,
            "isDelegateCall": true
          }
        ],
        "nonce": "0x8d22ada1e0037fd85f509c5e792a6fe29ea4353cae4c07420a5467d71a82ea1a",
        "deadline": "1793265425"
      },
      "primaryType": "ExecuteHooks",
      "types": {
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ],
        "ExecuteHooks": [
          {
            "type": "Call[]",
            "name": "calls"
          },
          {
            "type": "bytes32",
            "name": "nonce"
          },
          {
            "type": "uint256",
            "name": "deadline"
          }
        ],
        "Call": [
          {
            "type": "address",
            "name": "target"
          },
          {
            "type": "uint256",
            "name": "value"
          },
          {
            "type": "bytes",
            "name": "callData"
          },
          {
            "type": "bool",
            "name": "allowFailure"
          },
          {
            "type": "bool",
            "name": "isDelegateCall"
          }
        ]
      }
    }
  },
  "cowBungeeOrder": {
    "origin": "https://swap.cow.fi",
    "chainId": 42161,
    "typedData": {
      "domain": {
        "name": "Gnosis Protocol",
        "version": "v2",
        "chainId": 42161,
        "verifyingContract": "0x9008d19f58aabd9ed0d60971565aa8510560ab41"
      },
      "message": {
        "sellToken": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "buyToken": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "sellAmount": "100000000",
        "buyAmount": "99973796",
        "validTo": 1793265425,
        "kind": "sell",
        "partiallyFillable": false,
        "appData": "0xaff5a2f11a5a54d61ba24853e06ff69eb326b7ae083887a342a0d6dd754dc84f",
        "receiver": "0xc41803799fe6bd66ff9f2e586ce464e8f2b7bdf5",
        "feeAmount": "0",
        "sellTokenBalance": "erc20",
        "buyTokenBalance": "erc20"
      },
      "primaryType": "Order",
      "types": {
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ],
        "Order": [
          {
            "name": "sellToken",
            "type": "address"
          },
          {
            "name": "buyToken",
            "type": "address"
          },
          {
            "name": "receiver",
            "type": "address"
          },
          {
            "name": "sellAmount",
            "type": "uint256"
          },
          {
            "name": "buyAmount",
            "type": "uint256"
          },
          {
            "name": "validTo",
            "type": "uint32"
          },
          {
            "name": "appData",
            "type": "bytes32"
          },
          {
            "name": "feeAmount",
            "type": "uint256"
          },
          {
            "name": "kind",
            "type": "string"
          },
          {
            "name": "partiallyFillable",
            "type": "bool"
          },
          {
            "name": "sellTokenBalance",
            "type": "string"
          },
          {
            "name": "buyTokenBalance",
            "type": "string"
          }
        ]
      }
    }
  },
  "oneinchFusionUsdt0": {
    "origin": "https://1inch.com",
    "chainId": 42161,
    "typedData": {
      "types": {
        "Order": [
          {
            "name": "salt",
            "type": "uint256"
          },
          {
            "name": "maker",
            "type": "address"
          },
          {
            "name": "receiver",
            "type": "address"
          },
          {
            "name": "makerAsset",
            "type": "address"
          },
          {
            "name": "takerAsset",
            "type": "address"
          },
          {
            "name": "makingAmount",
            "type": "uint256"
          },
          {
            "name": "takingAmount",
            "type": "uint256"
          },
          {
            "name": "makerTraits",
            "type": "uint256"
          }
        ],
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ]
      },
      "domain": {
        "name": "1inch Aggregation Router",
        "version": "6",
        "chainId": 42161,
        "verifyingContract": "0x111111125421ca6dc452d289314280a0f8842a65"
      },
      "primaryType": "Order",
      "message": {
        "salt": "33701747982621627524049379668046599687423027305369398457683801444168612786477",
        "maker": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "receiver": "0x0000000000000000000000000000000000000000",
        "makerAsset": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "takerAsset": "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
        "makingAmount": "100000000",
        "takingAmount": "99084920",
        "makerTraits": "62419173104490761595518734106350460423626188188521150380839502523338921607168"
      }
    }
  },
  "oneinchFusionWeth": {
    "origin": "https://1inch.com",
    "chainId": 42161,
    "typedData": {
      "types": {
        "Order": [
          {
            "name": "salt",
            "type": "uint256"
          },
          {
            "name": "maker",
            "type": "address"
          },
          {
            "name": "receiver",
            "type": "address"
          },
          {
            "name": "makerAsset",
            "type": "address"
          },
          {
            "name": "takerAsset",
            "type": "address"
          },
          {
            "name": "makingAmount",
            "type": "uint256"
          },
          {
            "name": "takingAmount",
            "type": "uint256"
          },
          {
            "name": "makerTraits",
            "type": "uint256"
          }
        ],
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ]
      },
      "domain": {
        "name": "1inch Aggregation Router",
        "version": "6",
        "chainId": 42161,
        "verifyingContract": "0x111111125421ca6dc452d289314280a0f8842a65"
      },
      "primaryType": "Order",
      "message": {
        "salt": "33701747988794242058962323036377886876618513086586010046869870923810361251427",
        "maker": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "receiver": "0x0000000000000000000000000000000000000000",
        "makerAsset": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "takerAsset": "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
        "makingAmount": "2000000000",
        "takingAmount": "861113878956226572",
        "makerTraits": "33471150795161712739625987854073848363835857110335281518213651128356914069504"
      }
    }
  },
  "oneinchFusionPlus": {
    "origin": "https://1inch.com",
    "chainId": 42161,
    "typedData": {
      "types": {
        "Order": [
          {
            "name": "salt",
            "type": "uint256"
          },
          {
            "name": "maker",
            "type": "address"
          },
          {
            "name": "receiver",
            "type": "address"
          },
          {
            "name": "makerAsset",
            "type": "address"
          },
          {
            "name": "takerAsset",
            "type": "address"
          },
          {
            "name": "makingAmount",
            "type": "uint256"
          },
          {
            "name": "takingAmount",
            "type": "uint256"
          },
          {
            "name": "makerTraits",
            "type": "uint256"
          }
        ],
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ]
      },
      "domain": {
        "name": "1inch Aggregation Router",
        "version": "6",
        "chainId": 42161,
        "verifyingContract": "0x111111125421ca6dc452d289314280a0f8842a65"
      },
      "primaryType": "Order",
      "message": {
        "salt": "33701748004138498964465467972307900948388118853541794414705022719249846299434",
        "maker": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "receiver": "0x0000000000000000000000000000000000000000",
        "makerAsset": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "takerAsset": "0xda0000d4000015a526378bb6fafc650cea5966f8",
        "makingAmount": "500000000",
        "takingAmount": "494699161",
        "makerTraits": "62419173104490761595518734106457236408786452413740015927374835286184611020800"
      }
    }
  },
  "veloraPermit": {
    "origin": "https://app.velora.xyz",
    "chainId": 42161,
    "typedData": {
      "domain": {
        "name": "USD Coin",
        "version": "2",
        "verifyingContract": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "chainId": 42161
      },
      "message": {
        "owner": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "spender": "0x0000000000bbf5c5fd284e657f01bd000933c96d",
        "value": "500000000",
        "nonce": "21",
        "deadline": "1793523545"
      },
      "primaryType": "Permit",
      "types": {
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ],
        "Permit": [
          {
            "name": "owner",
            "type": "address"
          },
          {
            "name": "spender",
            "type": "address"
          },
          {
            "name": "value",
            "type": "uint256"
          },
          {
            "name": "nonce",
            "type": "uint256"
          },
          {
            "name": "deadline",
            "type": "uint256"
          }
        ]
      }
    }
  },
  "veloraDeltaOrder": {
    "origin": "https://app.velora.xyz",
    "chainId": 42161,
    "typedData": {
      "domain": {
        "chainId": 42161,
        "name": "Portikus",
        "version": "2.0.0",
        "verifyingContract": "0x0000000000bbf5c5fd284e657f01bd000933c96d"
      },
      "message": {
        "owner": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "beneficiary": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "srcToken": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "destToken": "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
        "srcAmount": "500000000",
        "destAmount": "499996031",
        "expectedAmount": "500496528",
        "deadline": 1793264945,
        "kind": 0,
        "nonce": "77730747552283095830734553819522740005791079665556591559219226856349769926201",
        "permit": "0x0000000000000000000000009858effd232b4033e47d90003d41ec34ecaeda940000000000000000000000000000000000bbf5c5fd284e657f01bd000933c96d000000000000000000000000000000000000000000000000000000001dcd6500000000000000000000000000000000000000000000000000000000006ae6ff59000000000000000000000000000000000000000000000000000000000000001b11111111111111111111111111111111111111111111111111111111111111112222222222222222222222222222222222222222222222222222222222222222",
        "partnerAndFee": "90631063861114836560958097440945986548822432573276877133894239693005947666945",
        "metadata": "0x",
        "bridge": {
          "protocolSelector": "0x00000000",
          "destinationChainId": 0,
          "outputToken": "0x0000000000000000000000000000000000000000",
          "protocolData": "0x",
          "scalingFactor": 0
        }
      },
      "primaryType": "Order",
      "types": {
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ],
        "Order": [
          {
            "name": "owner",
            "type": "address"
          },
          {
            "name": "beneficiary",
            "type": "address"
          },
          {
            "name": "srcToken",
            "type": "address"
          },
          {
            "name": "destToken",
            "type": "address"
          },
          {
            "name": "srcAmount",
            "type": "uint256"
          },
          {
            "name": "destAmount",
            "type": "uint256"
          },
          {
            "name": "expectedAmount",
            "type": "uint256"
          },
          {
            "name": "deadline",
            "type": "uint256"
          },
          {
            "name": "kind",
            "type": "uint8"
          },
          {
            "name": "nonce",
            "type": "uint256"
          },
          {
            "name": "partnerAndFee",
            "type": "uint256"
          },
          {
            "name": "permit",
            "type": "bytes"
          },
          {
            "name": "metadata",
            "type": "bytes"
          },
          {
            "name": "bridge",
            "type": "Bridge"
          }
        ],
        "Bridge": [
          {
            "name": "protocolSelector",
            "type": "bytes4"
          },
          {
            "name": "destinationChainId",
            "type": "uint256"
          },
          {
            "name": "outputToken",
            "type": "address"
          },
          {
            "name": "scalingFactor",
            "type": "int8"
          },
          {
            "name": "protocolData",
            "type": "bytes"
          }
        ]
      }
    }
  },
  "veloraBridgePermit": {
    "origin": "https://app.velora.xyz",
    "chainId": 42161,
    "typedData": {
      "domain": {
        "name": "USD Coin",
        "version": "2",
        "verifyingContract": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "chainId": 42161
      },
      "message": {
        "owner": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "spender": "0x0000000000bbf5c5fd284e657f01bd000933c96d",
        "value": "500000000",
        "nonce": "21",
        "deadline": "1793523683"
      },
      "primaryType": "Permit",
      "types": {
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ],
        "Permit": [
          {
            "name": "owner",
            "type": "address"
          },
          {
            "name": "spender",
            "type": "address"
          },
          {
            "name": "value",
            "type": "uint256"
          },
          {
            "name": "nonce",
            "type": "uint256"
          },
          {
            "name": "deadline",
            "type": "uint256"
          }
        ]
      }
    }
  },
  "veloraDeltaBridgeOrder": {
    "origin": "https://app.velora.xyz",
    "chainId": 42161,
    "typedData": {
      "domain": {
        "chainId": 42161,
        "name": "Portikus",
        "version": "2.0.0",
        "verifyingContract": "0x0000000000bbf5c5fd284e657f01bd000933c96d"
      },
      "message": {
        "owner": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "beneficiary": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
        "srcToken": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "destToken": "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
        "srcAmount": "500000000",
        "destAmount": "499987940",
        "expectedAmount": "499987940",
        "deadline": 1793265083,
        "kind": 0,
        "nonce": "81146988158371271390045123149032042854649385163837042438771400031587016823000",
        "permit": "0x0000000000000000000000009858effd232b4033e47d90003d41ec34ecaeda940000000000000000000000000000000000bbf5c5fd284e657f01bd000933c96d000000000000000000000000000000000000000000000000000000001dcd6500000000000000000000000000000000000000000000000000000000006ae6ffe3000000000000000000000000000000000000000000000000000000000000001b11111111111111111111111111111111111111111111111111111111111111112222222222222222222222222222222222222222222222222222222222222222",
        "partnerAndFee": "90631063861114836560958097440945986548822432573276877133894239693005947666944",
        "metadata": "0x",
        "bridge": {
          "protocolSelector": "0x2e09f389",
          "outputToken": "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
          "scalingFactor": 0,
          "protocolData": "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001a556",
          "destinationChainId": 8453
        }
      },
      "primaryType": "Order",
      "types": {
        "EIP712Domain": [
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "version",
            "type": "string"
          },
          {
            "name": "chainId",
            "type": "uint256"
          },
          {
            "name": "verifyingContract",
            "type": "address"
          }
        ],
        "Order": [
          {
            "name": "owner",
            "type": "address"
          },
          {
            "name": "beneficiary",
            "type": "address"
          },
          {
            "name": "srcToken",
            "type": "address"
          },
          {
            "name": "destToken",
            "type": "address"
          },
          {
            "name": "srcAmount",
            "type": "uint256"
          },
          {
            "name": "destAmount",
            "type": "uint256"
          },
          {
            "name": "expectedAmount",
            "type": "uint256"
          },
          {
            "name": "deadline",
            "type": "uint256"
          },
          {
            "name": "kind",
            "type": "uint8"
          },
          {
            "name": "nonce",
            "type": "uint256"
          },
          {
            "name": "partnerAndFee",
            "type": "uint256"
          },
          {
            "name": "permit",
            "type": "bytes"
          },
          {
            "name": "metadata",
            "type": "bytes"
          },
          {
            "name": "bridge",
            "type": "Bridge"
          }
        ],
        "Bridge": [
          {
            "name": "protocolSelector",
            "type": "bytes4"
          },
          {
            "name": "destinationChainId",
            "type": "uint256"
          },
          {
            "name": "outputToken",
            "type": "address"
          },
          {
            "name": "scalingFactor",
            "type": "int8"
          },
          {
            "name": "protocolData",
            "type": "bytes"
          }
        ]
      }
    }
  }
} satisfies Readonly<Record<string, CapturedRequest>>
